// What a call cost, worked out from its saved cost records. No database here, so the browser can use the types.

export type CostPart = "person" | "voice" | "scorecard" | "speech";
export type CostProvider = "anthropic" | "elevenlabs" | "deepgram" | "gemini" | "reused";

export type CostRow = {
  part: string;
  provider: string;
  /** null = the provider charged for this but we cannot tell how much. */
  costUsd: number | null;
  estimate: boolean;
  /** true = the provider's own figure is still on its way. */
  pending: boolean;
  note: string | null;
};

/**
 * exact: the provider's own dollar figure, or a true $0. estimate: worked out by us.
 * waiting: happened, but no figure at all yet. untracked: no usage was saved. none: did not happen.
 */
export type CostState = "exact" | "estimate" | "waiting" | "untracked" | "none";

export type CostLine = { part: CostPart; label: string; usd: number | null; state: CostState; note: string };
export type CostTotal = {
  usd: number | null;
  estimate: boolean;
  waiting: boolean;
  /** Labels of the parts whose cost is unknown and so is not in the total. */
  missing: string[];
};
export type CallCost = { lines: CostLine[]; total: CostTotal; pending: boolean };

/** What is known about the call itself, to tell "did not happen" from "not tracked". */
export type CallFacts = { hasPerson: boolean; called: boolean; scored: boolean };

const PARTS: { part: CostPart; label: string }[] = [
  { part: "person", label: "Person" },
  { part: "voice", label: "Voice" },
  { part: "scorecard", label: "Scorecard" },
  { part: "speech", label: "Transcription and tone" },
];

const NOT_YET: Record<CostPart, string> = {
  person: "Not created yet",
  voice: "Not called yet",
  scorecard: "Not scored",
  speech: "Not used",
};

function noteFor(part: CostPart, rows: CostRow[], analysed: boolean): string {
  if (rows.some((r) => r.costUsd === null && !r.pending)) return "Some of this could not be priced, so it is not included.";
  if (part === "person") {
    return rows.every((r) => r.provider === "reused") ? "Same person as an earlier call, so nothing to pay." : "Real Anthropic usage at the official price.";
  }
  if (part === "voice") {
    if (rows.some((r) => r.pending)) return "Based on the call length. ElevenLabs' real figure will replace it.";
    return rows.find((r) => r.note)?.note ?? "The cost ElevenLabs reported, including its AI model.";
  }
  if (part === "scorecard") return "Real Anthropic usage at the official price.";
  const silent = [["deepgram", "Deepgram"], ["gemini", "Gemini"]].filter(([id]) => !rows.some((r) => r.provider === id)).map(([, name]) => name);
  const base = "Real usage at the official Deepgram and Gemini prices.";
  return analysed && silent.length ? `Real usage at the official price. ${silent.join(" and ")} reported no usage, so none is counted.` : base;
}

export function breakdown(rows: CostRow[], facts: CallFacts): CallCost {
  const of = (part: CostPart) => rows.filter((r) => r.part === part);
  const scorecardTracked = of("scorecard").length > 0;
  const happened: Record<CostPart, boolean> = {
    person: facts.hasPerson,
    voice: facts.called,
    scorecard: facts.scored,
    // Once a scorecard is tracked, missing speech records mean Deepgram and Gemini reported nothing.
    speech: facts.scored && !scorecardTracked,
  };

  const missing: string[] = [];
  const lines = PARTS.map(({ part, label }): CostLine => {
    const mine = of(part);
    if (mine.length === 0) {
      if (happened[part]) {
        missing.push(label);
        return { part, label, usd: null, state: "untracked", note: "No usage was saved for this." };
      }
      const note = part === "speech" && scorecardTracked ? "Deepgram and Gemini reported no usage." : NOT_YET[part];
      return { part, label, usd: null, state: "none", note };
    }

    const priced = mine.filter((r) => r.costUsd !== null);
    const unpriced = mine.some((r) => r.costUsd === null && !r.pending);
    if (unpriced) missing.push(label);
    const note = noteFor(part, mine, facts.scored || scorecardTracked);
    if (priced.length === 0) {
      return unpriced
        ? { part, label, usd: null, state: "untracked", note: "The provider's usage could not be priced." }
        : { part, label, usd: null, state: "waiting", note: "Waiting for ElevenLabs' figure." };
    }
    const estimate = mine.some((r) => r.estimate || r.pending || r.costUsd === null);
    return { part, label, usd: priced.reduce((s, r) => s + (r.costUsd ?? 0), 0), state: estimate ? "estimate" : "exact", note };
  });

  const known = lines.filter((l) => l.usd !== null);
  return {
    lines,
    total: {
      usd: known.length ? known.reduce((s, l) => s + (l.usd ?? 0), 0) : null,
      estimate: lines.some((l) => l.state === "estimate" || l.state === "waiting"),
      waiting: lines.some((l) => l.state === "waiting"),
      missing,
    },
    pending: rows.some((r) => r.pending),
  };
}

export function formatUsd(usd: number, decimals: 2 | 3): string {
  const smallest = 10 ** -decimals;
  if (usd > 0 && usd < smallest / 2) return `<$${smallest.toFixed(decimals)}`;
  return `$${usd.toFixed(decimals)}`;
}

/** One short phrase for the call lists. */
export function totalLabel(t: CostTotal): string {
  if (t.usd === null) return t.waiting ? "Cost on its way" : t.missing.length ? "Cost not tracked" : "No cost";
  const parts = [`${formatUsd(t.usd, 2)}${t.estimate ? " estimate" : ""}`];
  if (t.waiting) parts.push("voice on its way");
  if (t.missing.length) parts.push("part not tracked");
  return parts.join(", ");
}

/* ---------- ElevenLabs' own billing details ---------- */

export type VoiceBilling = {
  /** true = the call is fully processed and the cost is there. */
  final: boolean;
  costUsd: number | null;
  /** false = we had to add something ElevenLabs does not include in its dollar total. */
  exact: boolean;
  durationSecs: number | null;
  tier: string | null;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * Reads the cost out of an ElevenLabs conversation.
 * `metadata.cost_fiat` is the total in USD: `charging.platform_price` (call time) plus `charging.llm_price` (its AI model).
 * `metadata.cost` is the same total in credits. On the Free plan the dollar figure is still filled in, as the value of
 * the credits used, although they come from the free monthly allowance.
 * Source: https://elevenlabs.io/docs/api-reference/conversations/get, checked 2026-12-22 and against six real calls.
 */
export function readVoiceBilling(conversation: unknown): VoiceBilling {
  const { status, metadata } = obj(conversation);
  const meta = obj(metadata);
  const charging = obj(meta.charging);
  const reported = num(meta.cost_fiat);
  const credits = num(meta.cost);

  // The owner's fee for a custom-rate voice is given in credits only and is not in the total. None of our voices has one.
  const fee = num(charging.voice_surcharge_charge) ?? 0;
  const feeUsd = fee > 0 && reported && credits ? fee * (reported / credits) : 0;
  // Post-call analysis is off for our agent. The docs do not say whether the total includes it, so it stops being exact.
  const analysis = num(obj(obj(charging.analysis).total).price) ?? 0;

  return {
    final: (status === "done" || status === "failed") && reported !== null,
    costUsd: reported === null ? null : reported + feeUsd,
    exact: fee === 0 && analysis === 0,
    durationSecs: num(meta.call_duration_secs),
    tier: typeof charging.tier === "string" ? charging.tier : null,
  };
}
