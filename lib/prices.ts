// Official list prices, and the maths that turns real usage into US dollars.
// All checked on 2026-12-22. A function returns null, never 0, when it cannot price something.

export type ClaudeUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  inference_geo?: string | null;
};

// USD per million tokens (cache write = the 5-minute cache).
// Source: https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-22.
const CLAUDE: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

export function claudeCostUsd(model: string, u: ClaudeUsage | null | undefined): number | null {
  const p = CLAUDE[model];
  if (!p || !u || (u.input_tokens == null && u.output_tokens == null && u.cache_read_input_tokens == null && u.cache_creation_input_tokens == null)) {
    return null;
  }
  const usd =
    ((u.input_tokens ?? 0) * p.input +
      (u.output_tokens ?? 0) * p.output +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) /
    1_000_000;
  return u.inference_geo === "us" ? usd * 1.1 : usd; // US-only processing costs 10% more (same page)
}

export type GeminiUsage = {
  promptTokenCount?: number;
  cachedContentTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
};

type GeminiPrice = { input: number; output: number; cached: number };

// Paid tier, USD per million tokens; audio costs the same as text on these models, and output includes thinking.
// A key on Google's free tier pays nothing, but the response does not say which tier it is on.
// Source: https://ai.google.dev/gemini-api/docs/pricing, checked 2026-12-22.
const FLASH_36: GeminiPrice = { input: 0.75, output: 3.75, cached: 0.075 };
const FLASH_36_2027: GeminiPrice = { input: 1.5, output: 7.5, cached: 0.15 };
const FLASH_36_RISE = Date.parse("2027-01-01T00:00:00-08:00"); // the page gives a date but no time zone; Google bills in Pacific time
const FLASH_LITE_35: GeminiPrice = { input: 0.3, output: 2.5, cached: 0.03 };

function geminiPrice(model: string, at: Date): GeminiPrice | null {
  if (model === "gemini-3.6-flash") return at.getTime() >= FLASH_36_RISE ? FLASH_36_2027 : FLASH_36;
  // Since 2026-12-01 Google sends gemini-2.5-flash requests to 3.5 Flash-Lite and bills them at its price.
  // Source: https://ai.google.dev/gemini-api/docs/deprecations, checked 2026-12-22.
  if (model === "gemini-3.5-flash-lite" || model === "gemini-2.5-flash") return FLASH_LITE_35;
  return null;
}

export function geminiCostUsd(model: string, u: GeminiUsage | null | undefined, at = new Date()): number | null {
  const p = geminiPrice(model, at);
  if (!p || u?.promptTokenCount == null) return null;
  const cached = u.cachedContentTokenCount ?? 0;
  const output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  return ((u.promptTokenCount - cached) * p.input + cached * p.cached + output * p.output) / 1_000_000;
}

// Nova-3 monolingual, pre-recorded, pay as you go. Billed per second with no rounding up.
// Source: https://deepgram.com/pricing, checked 2026-12-22.
const DEEPGRAM_USD_PER_MIN = 0.0043;

export function deepgramCostUsd(seconds: number | null | undefined): number | null {
  return seconds == null ? null : (seconds / 60) * DEEPGRAM_USD_PER_MIN;
}

// ElevenLabs, only until its real figure arrives. Call time is $0.08 a minute, with the AI model billed on top.
// Source: https://elevenlabs.io/pricing/agents, checked 2026-12-22.
const ELEVENLABS_USD_PER_MIN = 0.08;
// The AI model part has no per-minute price. These two fit the model charges on this account's five real calls
// of 13 to 279 seconds (Oct-Nov 2026, Claude Sonnet 5.5): a fixed part for the prompt, then a rate per minute.
const VOICE_LLM_USD_START = 0.013;
const VOICE_LLM_USD_PER_MIN = 0.01;

export function voiceEstimateUsd(seconds: number | null | undefined): number | null {
  if (seconds == null) return null;
  return VOICE_LLM_USD_START + (seconds / 60) * (ELEVENLABS_USD_PER_MIN + VOICE_LLM_USD_PER_MIN);
}
