// The paid fallback for the live highlight: when keywords miss, a small fast model picks the saved answer that fits.
// Haiku 5.5, thinking off, about $0.0003 a lookup. Any failure returns null so the call carries on untouched.

import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { anthropic, LIVE_MODEL } from "@/lib/anthropic";
import { costUsd, logUsage } from "@/lib/usage";
import type { BankEntry } from "@/lib/answerBank";

export const MAX_LOOKUPS_PER_CALL = 15;

const SYSTEM =
  "You help a salesperson during a live phone call. The prospect just said something. Pick the ONE saved question whose answer fits what the prospect is asking or objecting to right now. If none clearly fits, pick none. Reply only with the id.";

export async function pickAnswer(sessionId: string | null, said: string, entries: BankEntry[]): Promise<{ key: string | null; costUsd: number }> {
  if (entries.length === 0 || !said.trim()) return { key: null, costUsd: 0 };
  const list = entries.slice(0, 60);
  const ids = list.map((_, i) => `q${i + 1}`);
  const schema = z.object({ id: z.enum(["none", ...ids] as [string, ...string[]]) });
  const menu = list.map((e, i) => `${ids[i]}: ${e.question}`).join("\n");
  try {
    const res = await anthropic.messages.parse(
      {
        model: LIVE_MODEL,
        max_tokens: 64,
        system: SYSTEM,
        thinking: { type: "disabled" },
        messages: [{ role: "user", content: `Saved questions:\n${menu}\n\nThe prospect said: "${said.slice(0, 600)}"` }],
        output_config: { effort: "low", format: zodOutputFormat(schema) },
      },
      { timeout: 4000, maxRetries: 0 },
    );
    await logUsage(sessionId, "live_match", LIVE_MODEL, res.usage);
    const cost = costUsd(LIVE_MODEL, res.usage);
    const id = res.parsed_output?.id;
    const at = id && id !== "none" ? ids.indexOf(id) : -1;
    return { key: at >= 0 ? list[at].key : null, costUsd: cost };
  } catch (err) {
    console.error("live lookup failed", err instanceof Error ? err.message : err);
    return { key: null, costUsd: 0 };
  }
}
