import { z } from "zod";
import { askClaude } from "@/lib/askClaude";
import { RUBRIC, SCORING_GUIDE } from "@/lib/rubric";
import { formatTranscript, type Turn } from "@/lib/transcript";
import { flagInventedQuotes, keepVerified } from "@/lib/reportVerify";
import type { Preset } from "@/db/schema";
import type { Persona } from "@/lib/persona";
import { wordsUnderstood, type SpeechSummary } from "@/lib/speechMetrics";
import type { VoiceSummary } from "@/lib/voiceMetrics";
import type { Tone } from "@/lib/tone";

/*
 * The report is written in two focused calls that run in parallel. A single structured response
 * with every field is rejected by the API as too complex.
 */

// Call 1: the verdict, the scores and what to do next.
export const verdictSchema = z.object({
  headline: z.string().describe("One honest sentence summing up the call"),
  overallRating: z.number().describe("0-10, calibrated per the guide"),
  conversionScore: z.number().describe("0-100 probability this call reaches its goal or a firm step toward it"),
  conversionReasoning: z.string().describe("Why that probability, referring to this prospect's hidden fit and mood"),
  outcome: z.enum(["meeting_booked", "callback_agreed", "info_requested", "brushed_off", "hung_up", "ended_neutral"]),
  wins: z.array(z.string()).describe("What genuinely worked, specific"),
  topFixes: z
    .array(
      z.object({
        fix: z.string(),
        why: z.string(),
        howToPractice: z.string().describe("A concrete drill to try on the next call"),
      }),
    )
    .describe("Exactly three, most important first"),
  focusNextCall: z.string().describe("ONE thing to focus on for the next call, a single sentence"),
  stages: z
    .array(
      z.object({
        stage: z.enum(["opener", "reason_for_call", "discovery", "value_pitch", "objection_handling", "close"]),
        score: z.number().describe("0-10"),
        comment: z.string(),
      }),
    )
    .describe("One entry per stage, in call order"),
  goalClarity: z.object({
    score: z.number().describe("0-10: did the trainee make the purpose of the call and the ask clear?"),
    comment: z.string(),
  }),
  callControl: z.object({ score: z.number().describe("0-10"), comment: z.string() }),
  culturalFit: z.object({ score: z.number().describe("0-10"), notes: z.array(z.string()) }),
  selfReviewFeedback: z
    .string()
    .describe("Compare the trainee's own review with reality. If none was given, return an empty string."),
});

// Call 2: the evidence, the voice and the reveal of who the prospect was.
export const evidenceSchema = z.object({
  moments: z
    .array(
      z.object({
        timeSecs: z.number(),
        speaker: z.enum(["trainee", "prospect"]),
        quote: z.string().describe("EXACT words from the transcript at that moment; use '...' to skip words"),
        kind: z.enum(["win", "miss"]),
        what: z.string(),
        why: z.string(),
        betterLine: z.string().describe("For a miss: what a top closer would have said instead. Empty string for a win."),
      }),
    )
    .describe("The 6 to 12 most instructive moments in time order"),
  objections: z.array(
    z.object({
      timeSecs: z.number(),
      quote: z.string().describe("EXACT prospect words raising the objection or brush-off"),
      realObjection: z.boolean().describe("false if it was a reflex brush-off"),
      howHandled: z.string(),
      score: z.number().describe("0-10"),
      betterResponse: z.string(),
    }),
  ),
  missedSignals: z.array(
    z.object({
      timeSecs: z.number(),
      quote: z.string().describe("EXACT prospect words that signalled a pain, interest or opening"),
      meaning: z.string(),
      whatToDo: z.string(),
    }),
  ),
  voice: z.object({
    energy: z.number().describe("0-10"),
    confidence: z.number().describe("0-10"),
    warmth: z.number().describe("0-10"),
    summary: z.string().describe("Blend the measurements and the listener's notes into plain coaching about the voice"),
    issues: z.array(z.object({ timeSecs: z.number(), note: z.string() })),
  }),
  personaReveal: z.object({
    whoTheyWere: z.string().describe("Two sentences on who the prospect really was and what was happening for them"),
    feelings: z
      .array(z.object({ timeSecs: z.number(), feeling: z.string(), why: z.string() }))
      .describe("How the prospect felt at 4 to 8 points in the call, and what caused it"),
    hiddenTruth: z.string().describe("The real fit, budget and best realistic outcome, and whether the trainee found it"),
  }),
});

// Energy, confidence and warmth can only be judged by hearing the voice. When nothing heard it, they are not asked for.
export const unheardEvidenceSchema = evidenceSchema.extend({
  voice: evidenceSchema.shape.voice.omit({ energy: true, confidence: true, warmth: true }).extend({
    summary: z.string().describe("Plain coaching based only on the measurements. Do not say how the voice sounded"),
  }),
});

type HeardEvidence = z.infer<typeof evidenceSchema>;
type HeardVoice = HeardEvidence["voice"];

export type Verdict = z.infer<typeof verdictSchema>;
/** A null voice score means it was not analysed, never a guess. */
export type Evidence = Omit<HeardEvidence, "voice"> & {
  voice: Omit<HeardVoice, "energy" | "confidence" | "warmth"> & Record<"energy" | "confidence" | "warmth", number | null>;
};
export type Analysis = Verdict & Evidence;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n * 10) / 10));

const clamp10 = (n: number | null) => (n === null ? null : clamp(n, 0, 10));

export function clampScores(a: Analysis): Analysis {
  return {
    ...a,
    overallRating: clamp(a.overallRating, 0, 10),
    conversionScore: Math.round(clamp(a.conversionScore, 0, 100)),
    stages: a.stages.map((s) => ({ ...s, score: clamp(s.score, 0, 10) })),
    goalClarity: { ...a.goalClarity, score: clamp(a.goalClarity.score, 0, 10) },
    callControl: { ...a.callControl, score: clamp(a.callControl.score, 0, 10) },
    objections: a.objections.map((o) => ({ ...o, score: clamp(o.score, 0, 10) })),
    voice: {
      ...a.voice,
      energy: clamp10(a.voice.energy),
      confidence: clamp10(a.voice.confidence),
      warmth: clamp10(a.voice.warmth),
    },
    culturalFit: { ...a.culturalFit, score: clamp(a.culturalFit.score, 0, 10) },
  };
}

/**
 * Drop any quoted evidence that does not appear in the transcript, and mark invented quotes in the coach's own sentences.
 * `alsoQuotable` is other text the coach may quote, such as the trainee's own review.
 */
export function verifyAnalysis(a: Analysis, turns: Turn[], alsoQuotable: string[] = []): { analysis: Analysis; droppedQuotes: number } {
  const moments = keepVerified(a.moments, turns);
  const objections = keepVerified(a.objections, turns, "prospect");
  const signals = keepVerified(a.missedSignals, turns, "prospect");
  return {
    analysis: flagInventedQuotes({ ...a, moments: moments.kept, objections: objections.kept, missedSignals: signals.kept }, [
      ...turns.map((t) => t.text),
      ...alsoQuotable,
    ]),
    droppedQuotes: moments.dropped + objections.dropped + signals.dropped,
  };
}

const SYSTEM = `You are a world-class cold-call coach reviewing a practice call. The trainee is an Indian professional based in Dubai who is new to cold calling and is practising on AI prospects in the US, UK, Australia, Europe and the Gulf. They worry that they mumble and that people ask them to repeat themselves.
Coach honestly and specifically, like the best human trainer: name what worked first, then what to fix, and always say what to do instead. Use the rubric. Every quote you give must be copied exactly from the transcript. Refer to times in seconds from the start of the call.
In your own sentences, put words that were really said on the call (or written in the trainee's own review) in "double quotes", copied exactly. Put lines you suggest, examples and anything else in 'single quotes'. Double-quoted words are checked against the transcript.
Report measurements exactly as they are given, with the same meaning. Never turn one into a different number.

RUBRIC
${RUBRIC}

${SCORING_GUIDE}`;

export type ReportInput = {
  sessionId: string;
  preset: Preset;
  profile: string;
  persona: Persona;
  turns: Turn[];
  durationSecs: number;
  endedBy: string;
  selfReview: string | null;
  speech: SpeechSummary | null;
  voice: VoiceSummary | null;
  tone: Tone | null;
  perTurn: { t: number; wpm: number; words: number; lowConfidence: string[] }[];
};

function buildContext(input: ReportInput): string {
  const { preset, persona } = input;

  const measurements = [
    input.speech
      ? `SPEECH (from the recording, Deepgram): ${input.speech.wpm} words per minute while speaking; ${input.speech.fillerCount} fillers (${input.speech.fillersPerMin}/min); ${wordsUnderstood(input.speech) ?? 0}% of words understood clearly by speech recognition; longest unbroken run ${input.speech.longestRunSecs}s; ${input.speech.longPauses.length} long pauses by the trainee (silences while the prospect was talking are not counted). Hardest-to-recognise words: ${input.speech.lowConfidenceWords.map((w) => `"${w.word}"@${w.at}s`).join(", ") || "none"}.`
      : "SPEECH: not available.",
    input.voice
      ? `VOICE SIGNAL (from the microphone): pitch variation ${input.voice.pitchVariationSemitones} semitones (lively speech is about 3 or more; flat is under 1.5); monotone score ${input.voice.monotoneScore}/100 (higher is flatter); dynamic range ${input.voice.dynamicRangeDb} dB; ${Math.round(input.voice.trailingOffShare * 100)}% of ${input.voice.sentences} sentences trail off at the end; ${Math.round(input.voice.risingEndShare * 100)}% end on a rising pitch (sounds unsure). Energy by 15s block: ${input.voice.timeline.map((b) => `${b.startSecs}s:${b.avgDb}dB`).join(", ")}.`
      : "VOICE SIGNAL: not available.",
    input.tone
      ? `LISTENER'S NOTES (an AI that heard the recording): energy ${input.tone.energy}/10, confidence ${input.tone.confidence}/10, warmth ${input.tone.warmth}/10, easy to follow ${input.tone.easyToFollow}/10. ${input.tone.summary} Moments: ${input.tone.observations.map((o) => `${o.timeSecs}s ${o.kind}: ${o.note}`).join("; ")}.`
      : "LISTENER'S NOTES: not available. Nobody heard this recording. Do not score, guess or describe how the trainee sounded (energy, confidence, warmth, nervousness, tone of voice) anywhere in your answer. About the voice, report only what is measured above, and the words themselves.",
  ].join("\n");

  return `# What the trainee sells
Project: ${preset.name}
Offer: ${preset.offer}
Price: ${preset.price || "not specified"}
Ideal customer: ${preset.idealCustomer || "not specified"}
Goal of the call: ${preset.callGoal}

# What the trainee knew about the prospect before calling
${input.profile}

# The prospect, as built for this call (the trainee has NOT seen this)
${JSON.stringify(persona, null, 1)}

# Call facts
Duration: ${Math.round(input.durationSecs)}s. Ended by: ${input.endedBy}.

# Transcript (TRAINEE is the person being coached; PROSPECT is the AI; cues in brackets are the prospect's vocal expressions)
${formatTranscript(input.turns)}

# Measurements
${measurements}
Per trainee turn: ${input.perTurn.map((p) => `${p.t}s ${p.wpm}wpm/${p.words}w${p.lowConfidence.length ? ` unclear:${p.lowConfidence.join("/")}` : ""}`).join(" | ")}

# The trainee's own review of the call
${input.selfReview?.trim() || "(none given)"}`;
}

function ask<S extends z.ZodType>(sessionId: string, schema: S, context: string, task: string): Promise<z.infer<S>> {
  return askClaude({
    sessionId,
    part: "scorecard",
    schema,
    effort: "high",
    maxTokens: 12000,
    system: SYSTEM,
    content: `${context}\n\n# Your task\n${task}`,
  });
}

export async function analyzeCall(input: ReportInput): Promise<Analysis> {
  const context = buildContext(input);

  const heard = input.tone !== null;

  const [verdict, evidence] = await Promise.all([
    ask(
      input.sessionId,
      verdictSchema,
      context,
      "Give the verdict: ratings, conversion score, what worked, the three most important fixes, ONE focus for the next call, the six stage scores, goal clarity, call control and cultural fit. Include feedback on the trainee's own review if one was given.",
    ),
    ask(
      input.sessionId,
      heard ? evidenceSchema : unheardEvidenceSchema,
      context,
      "Give the evidence: the most instructive moments (each with an exact quote), every objection and how it was handled, any buying signals that were missed, the voice assessment " +
        (heard ? "(blend the measurements and the listener's notes)" : "(from the measurements only)") +
        ", and the reveal of who the prospect really was and how they felt. Quotes must be copied exactly from the transcript.",
    ),
  ]);

  const voice = {
    energy: null,
    confidence: null,
    warmth: null,
    ...evidence.voice,
  };
  return clampScores({ ...verdict, ...evidence, voice });
}
