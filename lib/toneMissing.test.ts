import { beforeEach, describe, expect, it, vi } from "vitest";

const askClaude = vi.hoisted(() => vi.fn());
vi.mock("@/lib/askClaude", () => ({ askClaude }));

import { analyzeCall, evidenceSchema, unheardEvidenceSchema, type ReportInput } from "@/lib/report";
import { toneProblem, withSeconds } from "@/lib/tone";

const verdict = {
  headline: "h", overallRating: 4, conversionScore: 50, conversionReasoning: "", outcome: "info_requested", wins: [], topFixes: [],
  focusNextCall: "", stages: [], goalClarity: { score: 5, comment: "" }, callControl: { score: 5, comment: "" },
  culturalFit: { score: 5, notes: [] }, selfReviewFeedback: "",
};
const evidence = (voice: object) => ({
  moments: [], objections: [], missedSignals: [], voice: { summary: "s", issues: [], ...voice },
  personaReveal: { whoTheyWere: "", feelings: [], hiddenTruth: "" },
});
const speech = { lowConfidenceWords: [], longPauses: [] } as unknown as ReportInput["speech"];
const tone = { energy: 7, confidence: 7, warmth: 7, easyToFollow: 7, summary: "warm", observations: [] };
const input = (over: Partial<ReportInput>) =>
  ({ sessionId: "s1", preset: {}, persona: {}, profile: "", turns: [], durationSecs: 60, endedBy: "", selfReview: null, speech, voice: null, tone: null, perTurn: [], ...over }) as unknown as ReportInput;

/** Runs the analysis with a fake Claude and returns what was asked of it. */
async function run(over: Partial<ReportInput>, voice: object) {
  askClaude.mockImplementation(async ({ schema }) => (schema === evidenceSchema || schema === unheardEvidenceSchema ? evidence(voice) : verdict));
  const result = await analyzeCall(input(over));
  return { result, asked: askClaude.mock.calls.map(([args]) => args as { schema: unknown; content: string }) };
}

beforeEach(() => {
  askClaude.mockReset();
});

describe("withSeconds", () => {
  const at = (...times: string[]) =>
    withSeconds({ ...tone, observations: times.map((time) => ({ time, kind: "issue" as const, note: "n" })) }, 230).observations.map((o) => o.timeSecs);

  it("turns clock times into seconds", () => {
    expect(at("0:07", "2:45", " 03:20 ")).toEqual([7, 165, 200]);
  });

  it("leaves out times it cannot read or that fall after the call", () => {
    expect(at("245", "about 1 min", "1:75", "5:20", "1:00")).toEqual([60]);
  });
});

describe("tone that nothing listened to", () => {
  it("does not ask Claude for energy, confidence or warmth", () => {
    expect(Object.keys(unheardEvidenceSchema.shape.voice.shape).sort()).toEqual(["issues", "summary"]);
  });

  it("leaves the scores empty and tells both requests not to guess", async () => {
    const { result, asked } = await run({ tone: null }, {});
    expect(result.voice).toMatchObject({ energy: null, confidence: null, warmth: null });
    expect(asked.map((a) => a.schema)).toContain(unheardEvidenceSchema);
    expect(asked).toHaveLength(2);
    for (const a of asked) expect(a.content).toContain("Nobody heard this recording");
  });

  it("keeps the scores when Gemini did listen", async () => {
    const { result, asked } = await run({ tone }, { energy: 7, confidence: 12, warmth: 0 });
    expect(result.voice).toMatchObject({ energy: 7, confidence: 10, warmth: 0 });
    expect(asked.map((a) => a.schema)).toContain(evidenceSchema);
    for (const a of asked) expect(a.content).not.toContain("Nobody heard this recording");
  });
});

describe("toneProblem", () => {
  it("explains why in plain words, without leaking the provider's message", () => {
    expect(toneProblem(new Error('{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT"}}'))).toBe("Google rejected the Gemini key.");
    expect(toneProblem(new Error("GEMINI_API_KEY is not set"))).toBe("There is no Gemini key set up.");
    expect(toneProblem(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'))).toBe("The Gemini key has reached its usage limit.");
    expect(toneProblem("boom")).toBe("Gemini could not analyse this recording.");
  });
});
