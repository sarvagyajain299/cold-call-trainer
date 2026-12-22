import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { recordCost } from "@/lib/costStore";
import { geminiCostUsd } from "@/lib/prices";

const toneSchema = z.object({
  energy: z.number().describe("0-10: vocal energy and liveliness"),
  confidence: z.number().describe("0-10: sounds sure of themselves versus nervous or hesitant"),
  warmth: z.number().describe("0-10: friendly, human, smiling voice versus cold or scripted"),
  easyToFollow: z.number().describe("0-10: how easy this voice is to follow for a native English listener on a phone line"),
  summary: z.string().describe("Two or three sentences on overall delivery"),
  observations: z.array(
    z.object({
      time: z.string().describe("When you hear it, as minutes:seconds from the start of the recording, e.g. 0:07 or 2:45"),
      kind: z.enum(["strength", "issue"]),
      note: z.string().describe("What you hear in the voice at this moment, e.g. 'trails off', 'rushed', 'warm and smiling'"),
    }),
  ),
});

type Heard = z.infer<typeof toneSchema>;
export type Tone = Omit<Heard, "observations"> & { observations: { timeSecs: number; kind: "strength" | "issue"; note: string }[] };

/**
 * Gemini thinks in minutes:seconds. Asked for plain seconds it wrote 2:45 as 245, so it now gives the clock time
 * and we convert it. A note whose time cannot be read, or falls after the call ended, is left out.
 */
export function withSeconds(heard: Heard, durationSecs: number): Tone {
  const observations = heard.observations.flatMap(({ time, ...note }) => {
    const clock = /^(\d{1,3}):([0-5]\d)$/.exec(time.trim());
    const timeSecs = clock ? Number(clock[1]) * 60 + Number(clock[2]) : Infinity;
    return timeSecs <= durationSecs + 2 ? [{ timeSecs, ...note }] : [];
  });
  return { ...heard, observations };
}

/** Why there are no tone notes, in words for the scorecard. */
export function toneProblem(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes("GEMINI_API_KEY is not set")) return "There is no Gemini key set up.";
  if (/API_KEY_INVALID|API key not valid|API key expired|PERMISSION_DENIED|UNAUTHENTICATED/i.test(message)) return "Google rejected the Gemini key.";
  if (/RESOURCE_EXHAUSTED|"code":429/.test(message)) return "The Gemini key has reached its usage limit.";
  return "Gemini could not analyse this recording.";
}

const MODELS = ["gemini-3.6-flash", "gemini-2.5-flash"];

const PROMPT = `You are an expert voice and sales coach listening to a recording of a trainee making a practice cold call.
The recording contains ONLY the trainee's microphone (the person they called is not audible). Gaps are the prospect speaking.
The trainee is an Indian English speaker calling business owners, and worries that they mumble.
Judge the VOICE, not the sales content: energy, confidence, warmth, enthusiasm versus flatness, nervousness, rushing, trailing off, apologetic tone, sounding scripted, and how easy they are to follow on a phone line.
Give 4 to 10 timestamped observations, a mix of strengths and issues, giving each time as minutes:seconds from the start of the recording. Be specific and honest.`;

export async function analyzeTone(audio: Buffer, sessionId: string, durationSecs: number): Promise<Tone> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const ai = new GoogleGenAI({ apiKey: key });
  const data = audio.toString("base64");

  let lastError: unknown;
  for (const model of MODELS) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/webm", data } }, { text: PROMPT }] }],
        config: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(toneSchema) },
      });
      // Saved before the answer is read: one we cannot use, and so retry on the next model, is still billed.
      const servedBy = res.modelVersion ?? model;
      recordCost(sessionId, {
        part: "speech",
        provider: "gemini",
        model: servedBy,
        usage: res.usageMetadata,
        costUsd: geminiCostUsd(servedBy, res.usageMetadata) ?? geminiCostUsd(model, res.usageMetadata),
        estimate: true,
      });
      return withSeconds(toneSchema.parse(JSON.parse(res.text ?? "")), durationSecs);
    } catch (err) {
      lastError = err;
      console.error(`tone analysis failed on ${model}`, err);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Tone analysis failed");
}
