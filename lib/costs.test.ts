import { describe, expect, it } from "vitest";
import { breakdown, formatUsd, readVoiceBilling, totalLabel, type CostRow } from "@/lib/costs";

const row = (over: Partial<CostRow>): CostRow => ({
  part: "scorecard", provider: "anthropic", costUsd: 0.2, estimate: true, pending: false, note: null, ...over,
});
const person = row({ part: "person", costUsd: 0.06 });
const reused = row({ part: "person", provider: "reused", costUsd: 0, estimate: false });
const voice = row({ part: "voice", provider: "elevenlabs", costUsd: 0.4, estimate: false });
const deepgram = row({ part: "speech", provider: "deepgram", costUsd: 0.02 });
const scored = { hasPerson: true, called: true, scored: true };

const line = (b: ReturnType<typeof breakdown>, part: string) => b.lines.find((l) => l.part === part)!;

describe("readVoiceBilling", () => {
  // Trimmed from the real 224 second call.
  const real = {
    status: "done",
    metadata: { call_duration_secs: 224, cost: 2977, cost_fiat: 0.2967723655311041,
      charging: { tier: "free", llm_price: 0.04781018, platform_price: 0.2489621855311041, voice_surcharge_charge: null, analysis: null } },
  };
  it("takes the total ElevenLabs reports, which is platform plus AI model", () => {
    const b = readVoiceBilling(real);
    expect(b).toMatchObject({ final: true, exact: true, durationSecs: 224, tier: "free" });
    expect(b.costUsd).toBeCloseTo(0.24896 + 0.04781, 4);
  });
  it("is not final while ElevenLabs is still processing, even if a figure is present", () => {
    expect(readVoiceBilling({ ...real, status: "processing" }).final).toBe(false);
  });
  it("is not final when the cost is missing or withheld", () => {
    expect(readVoiceBilling({ status: "done", metadata: { call_duration_secs: 9, cost_fiat: null } }).final).toBe(false);
    expect(readVoiceBilling({ status: "done", metadata: { cost_fiat: { withheld: true } } }).final).toBe(false);
  });
  it("adds a voice owner fee, which ElevenLabs leaves out of its total, and stops calling it exact", () => {
    const m = real.metadata;
    const b = readVoiceBilling({ status: "done", metadata: { ...m, cost: 1000, cost_fiat: 0.2, charging: { ...m.charging, voice_surcharge_charge: 500 } } });
    expect(b.costUsd).toBeCloseTo(0.3);
    expect(b.exact).toBe(false);
  });
  it("copes with rubbish", () => expect(readVoiceBilling(null).final).toBe(false));
});

describe("breakdown", () => {
  it("adds every row, including retries, into one line per part", () => {
    const b = breakdown([person, voice, row({}), row({}), row({ costUsd: 0.1 }), deepgram], scored);
    expect(line(b, "scorecard").usd).toBeCloseTo(0.5);
    expect(b.total).toMatchObject({ estimate: true, missing: [] });
    expect(b.total.usd).toBeCloseTo(0.98);
  });
  it("has no estimate label when every line is exact", () => {
    const b = breakdown([reused, voice], { hasPerson: true, called: true, scored: false });
    expect(b.total).toMatchObject({ usd: 0.4, estimate: false, missing: [] });
    expect(totalLabel(b.total)).toBe("$0.40");
  });
  it("shows a reused person as exactly $0", () => {
    const l = line(breakdown([reused], { hasPerson: true, called: false, scored: false }), "person");
    expect(l).toMatchObject({ state: "exact", usd: 0 });
  });
  it("shows a person made before tracking as not tracked, and says so on the total", () => {
    const b = breakdown([voice], { hasPerson: true, called: true, scored: false });
    expect(line(b, "person")).toMatchObject({ state: "untracked", usd: null });
    expect(b.total).toMatchObject({ usd: 0.4, missing: ["Person"] });
    expect(totalLabel(b.total)).toBe("$0.40, part not tracked");
  });
  it("shows a call from before tracking as not tracked, never $0", () => {
    const b = breakdown([], scored);
    expect(b.lines.map((l) => l.state)).toEqual(["untracked", "untracked", "untracked", "untracked"]);
    expect(b.total.usd).toBeNull();
    expect(totalLabel(b.total)).toBe("Cost not tracked");
  });
  it("marks parts that have not happened as none, not untracked", () => {
    const b = breakdown([person, voice], { hasPerson: true, called: true, scored: false });
    expect(line(b, "scorecard").state).toBe("none");
    expect(line(b, "speech").state).toBe("none");
    expect(b.total.missing).toEqual([]);
  });
  it("labels a waiting voice figure as an estimate, then exact once it arrives", () => {
    const waiting = breakdown([reused, { ...voice, costUsd: 0.39, estimate: true, pending: true }], { hasPerson: true, called: true, scored: false });
    expect(line(waiting, "voice").state).toBe("estimate");
    expect(waiting.pending).toBe(true);
    expect(totalLabel(waiting.total)).toBe("$0.39 estimate");
    const done = breakdown([reused, voice], { hasPerson: true, called: true, scored: false });
    expect(line(done, "voice").state).toBe("exact");
    expect(done.pending).toBe(false);
  });
  it("does not count a row whose cost is unknown as $0", () => {
    const b = breakdown([person, voice, row({}), row({ costUsd: null }), deepgram], scored);
    expect(line(b, "scorecard")).toMatchObject({ usd: 0.2, state: "estimate" });
    expect(b.total.missing).toEqual(["Scorecard"]);
  });
  it("says when transcription or tone reported no usage", () => {
    expect(line(breakdown([person, voice, row({}), deepgram], scored), "speech").note).toContain("Gemini");
    const none = line(breakdown([person, voice, row({})], scored), "speech");
    expect(none).toMatchObject({ state: "none", usd: null });
  });
});

describe("formatUsd", () => {
  it("never rounds a real cost down to zero", () => {
    expect(formatUsd(0.0004, 2)).toBe("<$0.01");
    expect(formatUsd(0.0004, 3)).toBe("<$0.001");
    expect(formatUsd(0, 2)).toBe("$0.00");
    expect(formatUsd(0.2967, 3)).toBe("$0.297");
  });
});
