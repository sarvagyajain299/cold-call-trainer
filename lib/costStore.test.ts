import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { costs, presets, sessions } from "@/db/schema";
import { costsByCall, noteCallEnded, noteCallStarted, notePersonReused, recordCost, recordVoiceBilling, refreshPendingVoice } from "@/lib/costStore";
import { readVoiceBilling } from "@/lib/costs";

const call = { id: "s1", persona: "{}", conversationId: "c1", report: null, status: "scoring" };
const only = () => costsByCall([call]).get("s1")!;
const voice = () => only().lines.find((l) => l.part === "voice")!;
const answer = (cost_fiat: number | null, status = "done") =>
  ({ status, metadata: { call_duration_secs: 240, cost: 2000, cost_fiat, charging: { tier: "starter" } } });
const respond = (body: unknown, ok = true) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })));

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  db.delete(sessions).run();
  db.delete(presets).run();
  db.insert(presets).values({ id: "p1", name: "P", offer: "O", callGoal: "G", createdAt: 1 }).run();
  db.insert(sessions).values({ id: "s1", presetId: "p1", profile: "x", difficulty: "easy", persona: "{}", createdAt: 1 }).run();
});

describe("voice cost", () => {
  it("shows an estimate straight away, then the real figure when it arrives", async () => {
    noteCallStarted("s1", "c1");
    noteCallEnded("s1", "c1", 240);
    expect(voice().state).toBe("estimate");
    expect(voice().usd).toBeGreaterThan(0.3);

    respond(answer(null, "processing"));
    expect(await refreshPendingVoice()).toEqual({ updated: 0, pending: 1 });
    expect(voice().state).toBe("estimate");

    respond(answer(0.4354));
    expect(await refreshPendingVoice()).toEqual({ updated: 1, pending: 0 });
    expect(voice()).toMatchObject({ state: "exact", usd: 0.4354 });
  });
  it("never goes back from the real figure to an estimate", () => {
    noteCallStarted("s1", "c1");
    recordVoiceBilling("s1", "c1", readVoiceBilling(answer(0.4354)));
    noteCallStarted("s1", "c1");
    noteCallEnded("s1", "c1", 10);
    recordVoiceBilling("s1", "c1", readVoiceBilling(answer(null, "processing")));
    expect(voice()).toMatchObject({ state: "exact", usd: 0.4354 });
  });
  it("still finds the cost of a call whose tab was closed before it could be saved", async () => {
    noteCallStarted("s1", "c1");
    expect(voice().usd).toBeNull();
    respond(answer(0.1));
    await refreshPendingVoice();
    expect(voice()).toMatchObject({ state: "exact", usd: 0.1 });
  });
  it("uses the length ElevenLabs gives while its cost is not ready", async () => {
    noteCallStarted("s1", "c1");
    respond(answer(null, "processing"));
    expect((await refreshPendingVoice()).updated).toBe(1);
    expect(voice().state).toBe("estimate");
    expect(voice().usd).toBeGreaterThan(0.3);
  });
  it("keeps the estimate when ElevenLabs cannot be reached", async () => {
    noteCallEnded("s1", "c1", 240);
    respond({}, false);
    expect(await refreshPendingVoice()).toEqual({ updated: 0, pending: 1 });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await refreshPendingVoice()).toEqual({ updated: 0, pending: 1 });
    expect(voice().state).toBe("estimate");
  });
});

describe("records", () => {
  it("marks a reused person as $0", () => {
    notePersonReused("s1");
    expect(only().lines[0]).toMatchObject({ part: "person", state: "exact", usd: 0 });
  });
  it("never throws when a cost cannot be saved", () => {
    expect(() => recordCost("no-such-call", { part: "person", provider: "anthropic", costUsd: 1, estimate: true })).not.toThrow();
    expect(db.select().from(costs).all()).toHaveLength(0);
  });
  it("deletes the records with the call, however it is deleted", () => {
    recordCost("s1", { part: "person", provider: "anthropic", costUsd: 1, estimate: true });
    noteCallStarted("s1", "c1");
    expect(db.select().from(costs).all()).toHaveLength(2);
    db.delete(sessions).where(eq(sessions.presetId, "p1")).run();
    expect(db.select().from(costs).all()).toHaveLength(0);
  });
});
