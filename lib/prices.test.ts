import { describe, expect, it } from "vitest";
import { claudeCostUsd, deepgramCostUsd, geminiCostUsd, voiceEstimateUsd } from "@/lib/prices";

const M = 1_000_000;
const DEC = new Date("2026-12-22T12:00:00Z");
const JAN = new Date("2027-01-02T12:00:00Z");

describe("claudeCostUsd", () => {
  it("prices Opus 5.5 input, output and cache tokens", () => {
    expect(claudeCostUsd("claude-opus-5-5", { input_tokens: M, output_tokens: M })).toBeCloseTo(24);
    expect(claudeCostUsd("claude-opus-5-5", { cache_read_input_tokens: M })).toBeCloseTo(0.2);
    expect(claudeCostUsd("claude-opus-5-5", { cache_creation_input_tokens: M })).toBeCloseTo(5);
  });
  it("matches a real scorecard request", () => {
    expect(claudeCostUsd("claude-opus-5-5", { input_tokens: 10342, output_tokens: 6613 })).toBeCloseTo(0.173628, 6);
  });
  it("adds the 10% charge for US-only processing", () => {
    expect(claudeCostUsd("claude-opus-5-5", { input_tokens: M, inference_geo: "us" })).toBeCloseTo(4.4);
  });
  it("returns null, never $0, for a model with no known price or a response with no usage", () => {
    expect(claudeCostUsd("claude-unknown", { input_tokens: 5 })).toBeNull();
    expect(claudeCostUsd("claude-opus-5-5", null)).toBeNull();
    expect(claudeCostUsd("claude-opus-5-5", {})).toBeNull();
  });
});

describe("geminiCostUsd", () => {
  const usage = { promptTokenCount: M, candidatesTokenCount: 100_000, thoughtsTokenCount: 900_000 };
  it("counts thinking tokens as output", () => {
    expect(geminiCostUsd("gemini-3.6-flash", usage, DEC)).toBeCloseTo(0.75 + 3.75);
  });
  it("uses the higher price from 1 January 2027", () => {
    expect(geminiCostUsd("gemini-3.6-flash", usage, JAN)).toBeCloseTo(1.5 + 7.5);
  });
  it("prices the fallback model at the Flash-Lite rates Google now bills it at", () => {
    expect(geminiCostUsd("gemini-2.5-flash", usage, DEC)).toBeCloseTo(0.3 + 2.5);
  });
  it("charges cached input at the cache price", () => {
    expect(geminiCostUsd("gemini-3.6-flash", { promptTokenCount: M, cachedContentTokenCount: M }, DEC)).toBeCloseTo(0.075);
  });
  it("returns null for an unknown model or missing usage", () => {
    expect(geminiCostUsd("gemini-x", usage, DEC)).toBeNull();
    expect(geminiCostUsd("gemini-3.6-flash", undefined, DEC)).toBeNull();
  });
});

describe("deepgramCostUsd", () => {
  it("prices by the second", () => {
    expect(deepgramCostUsd(60)).toBeCloseTo(0.0043);
    expect(deepgramCostUsd(90)).toBeCloseTo(0.00645);
  });
  it("returns null when the length is missing", () => expect(deepgramCostUsd(undefined)).toBeNull());
});

describe("voiceEstimateUsd", () => {
  // Real calls on this account: [seconds, what ElevenLabs charged].
  it.each([[188, 0.3072], [279, 0.4354], [260, 0.3955]])("is within 15%% of a real %ss call", (secs, real) => {
    expect(Math.abs((voiceEstimateUsd(secs) as number) - real) / real).toBeLessThan(0.15);
  });
  it("returns null when the length is unknown", () => expect(voiceEstimateUsd(null)).toBeNull());
});
