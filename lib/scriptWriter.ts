// Writes the word-for-word call script for one project (Opus, one call, about $0.06-0.10).
// Only the project's own offer, price and facts may supply numbers or promises; past lines are wording examples only.

import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { anthropic, PERSONA_MODEL } from "@/lib/anthropic";
import { logUsage } from "@/lib/usage";
import type { Preset } from "@/db/schema";
import type { BankEntry } from "@/lib/answerBank";
import { SCRIPT_ORDER } from "@/lib/sheetModel";

const line = (what: string) => z.string().describe(`${what} 1 or 2 short sentences, under 35 words in total.`);

export const scriptSchema = z.object({
  script_opener: line("Greeting with [Name], who is calling and from which company, an honest note that this is an unexpected call, and permission to take 30 seconds."),
  script_reason: line("Why you are calling this kind of business: a real problem the offer solves, in their words."),
  script_question: line("One open question that gets them talking about that problem."),
  script_pitch: line("What you do and the one result that matters, using only facts from the offer, price and facts."),
  script_ask: line("Ask for the goal of the call, specific and easy to say yes to."),
  script_confirm: line("Confirm the next step and the detail you need (e.g. which number or email)."),
  script_exit: line("A polite, short exit if they say no, leaving the door open."),
});
export type WrittenScript = z.infer<typeof scriptSchema>;

const SYSTEM = `You write a word-for-word cold-call script that a trainee reads aloud. The trainee is new to cold calling, is an Indian professional based in Dubai, and tends to mumble, so every sentence must be short, plain and easy to say slowly.
Rules:
- Real words only. The only placeholders allowed are [Name] (the prospect's first name) and [Business] (their business name). Never write any other [bracket].
- Every number, price, time, guarantee or promise must come from the PROJECT section (offer, price, facts). If a fact is not there, leave it out; do not guess or round. Never invent results, client names or statistics.
- Example lines from past calls show the trainee's own good wording. Copy their tone and phrasing, but take no facts from them.
- If the caller's name or company is not given, write the opener without them rather than making one up.
- No jargon or buzzwords ("digital presence", "solutions", "leverage"). No apologies for calling. No "did I catch you at a bad time".
- Each step is 1 or 2 short sentences. The whole call reads in under a minute.`;

export async function writeScript(preset: Preset, opts: { prospectTypes: { label: string; profile: string }[]; examples: BankEntry[] }): Promise<WrittenScript> {
  const types = opts.prospectTypes.slice(0, 6).map((t) => `- ${t.label}: ${t.profile.replace(/\s+/g, " ").slice(0, 300)}`).join("\n");
  const examples = opts.examples
    .filter((e) => e.answer.trim())
    .slice(0, 14)
    .map((e) => `- They: "${e.question}" → You: "${e.answer}"`)
    .join("\n");
  const user = `PROJECT
Caller: ${preset.callerName || "(not given)"}
Company: ${preset.company || "(not given)"}
What they sell: ${preset.offer}
Price: ${preset.price || "(not given)"}
Facts they can promise: ${preset.facts || "(none given)"}
Ideal customer: ${preset.idealCustomer || "(not given)"}
Goal of the call: ${preset.callGoal}

PEOPLE THEY CALL (saved prospect types)
${types || "(none saved)"}

EXAMPLE LINES FROM PAST CALLS (wording only, facts may be wrong)
${examples || "(none yet)"}

Write the script, one field per step, in call order: ${SCRIPT_ORDER.join(", ")}.`;

  const res = await anthropic.messages.parse({
    model: PERSONA_MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: "user", content: user }],
    output_config: { effort: "medium", format: zodOutputFormat(scriptSchema) },
  });
  await logUsage(null, `script:${preset.id}`, PERSONA_MODEL, res.usage);
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("The script could not be written");
  return res.parsed_output;
}

/** One line per step, trimmed. */
export function scriptLines(s: WrittenScript): Record<string, string[]> {
  return Object.fromEntries(SCRIPT_ORDER.map((id) => [id, [s[id].replace(/\s+/g, " ").trim()].filter(Boolean)]));
}
