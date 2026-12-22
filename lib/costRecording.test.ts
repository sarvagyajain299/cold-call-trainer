import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/anthropic", () => ({ anthropic: { messages: { create } }, PERSONA_MODEL: "claude-opus-5-5" }));
vi.mock("@google/genai", () => ({ GoogleGenAI: class { models = { generateContent }; } }));

import { z } from "zod";
import { db } from "@/lib/db";
import { costs, presets, sessions } from "@/db/schema";
import { askClaude } from "@/lib/askClaude";
import { transcribeWords } from "@/lib/deepgram";
import { analyzeTone } from "@/lib/tone";

const rows = () => db.select().from(costs).all();
const reply = (text: string, over = {}) => ({
  model: "claude-opus-5-5", stop_reason: "end_turn", stop_details: null,
  content: [{ type: "thinking", thinking: "" }, { type: "text", text }],
  usage: { input_tokens: 1000, output_tokens: 1000 }, ...over,
});
const ask = () => askClaude({ sessionId: "s1", part: "scorecard", schema: z.object({ a: z.number() }), effort: "low", maxTokens: 10, system: "s", content: "c" });
const tone = { energy: 5, confidence: 5, warmth: 5, easyToFollow: 5, summary: "ok", observations: [] };
const usageMetadata = { promptTokenCount: 10_000, candidatesTokenCount: 1000 };

beforeEach(() => {
  create.mockReset();
  generateContent.mockReset();
  vi.unstubAllGlobals();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  db.delete(sessions).run();
  db.delete(presets).run();
  db.insert(presets).values({ id: "p1", name: "P", offer: "O", callGoal: "G", createdAt: 1 }).run();
  db.insert(sessions).values({ id: "s1", presetId: "p1", profile: "x", difficulty: "easy", createdAt: 1 }).run();
});

describe("askClaude", () => {
  it("returns the parsed answer and records its cost", async () => {
    create.mockResolvedValue(reply('{"a":1}'));
    expect(await ask()).toEqual({ a: 1 });
    expect(rows()).toMatchObject([{ part: "scorecard", provider: "anthropic", costUsd: 0.024, estimate: true }]);
  });
  it("records the cost of an answer that was cut off and cannot be read", async () => {
    create.mockResolvedValue(reply('{"a":', { stop_reason: "max_tokens" }));
    await expect(ask()).rejects.toThrow();
    expect(rows()).toMatchObject([{ costUsd: 0.024 }]);
  });
  it("records a refusal partway through, which is billed", async () => {
    create.mockResolvedValue(reply("", { stop_reason: "refusal", stop_details: { category: "cyber" } }));
    await expect(ask()).rejects.toThrow();
    expect(rows()).toMatchObject([{ costUsd: 0.024 }]);
  });
  it("records $0 for a refusal before any output, which is not billed", async () => {
    create.mockResolvedValue(reply("", { stop_reason: "refusal", stop_details: { category: null }, usage: { input_tokens: 1000, output_tokens: 0 } }));
    await expect(ask()).rejects.toThrow();
    expect(rows()).toMatchObject([{ costUsd: 0 }]);
  });
  it("still answers when the cost cannot be saved", async () => {
    db.delete(sessions).run();
    create.mockResolvedValue(reply('{"a":1}'));
    expect(await ask()).toEqual({ a: 1 });
  });
});

describe("analyzeTone", () => {
  it("records both models when the first is billed but its answer is unusable", async () => {
    generateContent.mockResolvedValueOnce({ text: "not json", usageMetadata, modelVersion: "gemini-3.6-flash" });
    generateContent.mockResolvedValueOnce({ text: JSON.stringify(tone), usageMetadata, modelVersion: "gemini-3.5-flash-lite" });
    expect(await analyzeTone(Buffer.from("x"), "s1", 60)).toEqual(tone);
    expect(rows().map((r) => r.model)).toEqual(["gemini-3.6-flash", "gemini-3.5-flash-lite"]);
    expect(rows().every((r) => (r.costUsd ?? 0) > 0)).toBe(true);
  });
  it("records nothing for a request that was rejected", async () => {
    generateContent.mockRejectedValue(new Error("API key not valid"));
    await expect(analyzeTone(Buffer.from("x"), "s1", 60)).rejects.toThrow();
    expect(rows()).toHaveLength(0);
  });
});

describe("transcribeWords", () => {
  it("records the cost from the length Deepgram reports", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ metadata: { duration: 120 }, results: { channels: [] } })));
    expect(await transcribeWords(Buffer.from("x"), "s1")).toEqual([]);
    expect(rows()).toMatchObject([{ part: "speech", provider: "deepgram", costUsd: 0.0086, estimate: true }]);
  });
});
