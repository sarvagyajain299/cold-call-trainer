import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { anthropic, PERSONA_MODEL } from "@/lib/anthropic";
import { recordCost } from "@/lib/costStore";
import type { CostPart } from "@/lib/costs";
import { claudeCostUsd } from "@/lib/prices";

// A refusal before any output still reports its tokens, but only these categories are billed.
// Source: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing, checked 2026-12-22.
const BILLED_REFUSALS = ["bio", "frontier_llm", "reasoning_extraction"];

function wasBilled(res: Anthropic.Message): boolean {
  if (res.stop_reason !== "refusal" || res.usage.output_tokens > 0) return true;
  return BILLED_REFUSALS.includes(res.stop_details?.category ?? "");
}

/**
 * One structured request to Claude. Its cost is saved before the answer is read: an answer that was cut off
 * or refused is still billed, and the SDK's own `parse()` throws without giving us its usage.
 * Throws when Claude gave no usable answer.
 */
export async function askClaude<S extends z.ZodType>(args: {
  sessionId: string;
  part: CostPart;
  schema: S;
  effort: "low" | "high";
  maxTokens: number;
  system: string;
  content: string;
}): Promise<z.infer<S>> {
  const format = zodOutputFormat(args.schema);
  const res = await anthropic.messages.create({
    model: PERSONA_MODEL,
    max_tokens: args.maxTokens,
    system: args.system,
    messages: [{ role: "user", content: args.content }],
    output_config: { effort: args.effort, format },
  });

  recordCost(args.sessionId, {
    part: args.part,
    provider: "anthropic",
    model: res.model,
    usage: res.usage,
    // The response may name a dated version of the model we asked for.
    costUsd: wasBilled(res) ? (claudeCostUsd(res.model, res.usage) ?? claudeCostUsd(PERSONA_MODEL, res.usage)) : 0,
    estimate: true,
  });

  const text = res.content.find((b) => b.type === "text")?.text;
  if (res.stop_reason === "refusal" || !text) throw new Error("Claude did not return an answer");
  return format.parse(text) as z.infer<S>;
}
