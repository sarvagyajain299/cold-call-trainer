// Cost meter: records the real token counts of every Claude call.

// USD per million tokens (cache write = 5-minute cache).
// Source: https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-11-20.
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  // Prompts up to 100k tokens (the live matcher sends about 1-2k). Checked 2026-11-21 on the same page.
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export type TokenUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export function costUsd(model: string, u: TokenUsage): number {
  const p = PRICES[model];
  if (!p) return 0;
  return (
    ((u.input_tokens ?? 0) * p.input +
      (u.output_tokens ?? 0) * p.output +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) /
    1_000_000
  );
}

/** Never throws: a logging problem must not break a call or a scorecard. */
export async function logUsage(sessionId: string | null, kind: string, model: string, u: TokenUsage) {
  try {
    const { sqlite } = await import("@/lib/db");
    sqlite
      .prepare(
        "INSERT INTO llm_usage (session_id, kind, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      )
      .run(
        sessionId,
        kind,
        model,
        u.input_tokens ?? 0,
        u.output_tokens ?? 0,
        u.cache_read_input_tokens ?? 0,
        u.cache_creation_input_tokens ?? 0,
        costUsd(model, u),
        Date.now(),
      );
  } catch (err) {
    console.error("could not log usage", err);
  }
}

export type UsageRow = { kind: string; input: number; output: number; cost: number };

export async function usageForSession(sessionId: string): Promise<{ rows: UsageRow[]; total: number }> {
  const { sqlite } = await import("@/lib/db");
  const rows = sqlite
    .prepare(
      "SELECT kind, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cost_usd) AS cost FROM llm_usage WHERE session_id = ? GROUP BY kind ORDER BY MIN(created_at)",
    )
    .all(sessionId) as UsageRow[];
  return { rows, total: rows.reduce((s, r) => s + r.cost, 0) };
}
