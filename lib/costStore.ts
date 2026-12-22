import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { costs } from "@/db/schema";
import { breakdown, readVoiceBilling, type CallCost, type CostPart, type CostProvider, type CostRow, type VoiceBilling } from "@/lib/costs";
import { voiceEstimateUsd } from "@/lib/prices";
import { fetchConversation } from "@/lib/transcript";

/** Saving a cost must never break a call or a scorecard, so every write goes through here. */
function safely(what: string, write: () => void) {
  try {
    write();
  } catch (err) {
    console.error(`could not save ${what}`, err);
  }
}

export function recordCost(
  sessionId: string,
  c: { part: CostPart; provider: CostProvider; model?: string; usage?: unknown; costUsd: number | null; estimate: boolean },
) {
  safely("a cost", () => {
    const now = Date.now();
    db.insert(costs)
      .values({
        sessionId, part: c.part, provider: c.provider, model: c.model, costUsd: c.costUsd, estimate: c.estimate,
        usage: c.usage == null ? null : JSON.stringify(c.usage),
        createdAt: now, updatedAt: now,
      })
      .run();
  });
}

/** "Call again" copies the person, so there is nothing to pay for them. */
export function notePersonReused(sessionId: string) {
  recordCost(sessionId, { part: "person", provider: "reused", costUsd: 0, estimate: false });
}

/* ---------- Voice: one record per ElevenLabs conversation, pending until its real cost arrives ---------- */

const pendingRow = (conversationId: string) => and(eq(costs.externalId, conversationId), eq(costs.pending, true));

/** Saved as soon as the line connects, so a call still has a cost if the tab is closed halfway. */
export function noteCallStarted(sessionId: string, conversationId: string) {
  safely("the start of a call", () => {
    const now = Date.now();
    db.insert(costs)
      .values({
        sessionId, part: "voice", provider: "elevenlabs", externalId: conversationId,
        costUsd: null, estimate: true, pending: true, createdAt: now, updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
  });
}

/** Shows an estimate from the call's length until ElevenLabs has the real figure. */
export function noteCallEnded(sessionId: string, conversationId: string, durationSecs: number | null) {
  noteCallStarted(sessionId, conversationId);
  const costUsd = voiceEstimateUsd(durationSecs);
  if (costUsd === null) return;
  safely("a voice estimate", () => {
    db.update(costs).set({ costUsd, updatedAt: Date.now() }).where(pendingRow(conversationId)).run();
  });
}

/** Swaps the estimate for ElevenLabs' figure once it is final. A final figure is never overwritten. */
export function recordVoiceBilling(sessionId: string, conversationId: string, b: VoiceBilling) {
  noteCallEnded(sessionId, conversationId, b.durationSecs);
  if (!b.final) return;
  safely("the voice cost", () => {
    db.update(costs)
      .set({
        costUsd: b.costUsd,
        estimate: !b.exact,
        pending: false,
        usage: JSON.stringify({ durationSecs: b.durationSecs, tier: b.tier }),
        note: b.tier === "free" ? "The value ElevenLabs reported. On its Free plan this comes out of your free credits." : null,
        updatedAt: Date.now(),
      })
      .where(pendingRow(conversationId))
      .run();
  });
}

const REFRESH_LIMIT = 20;

/** Asks ElevenLabs (a free lookup) for the real cost of calls still showing an estimate. */
export async function refreshPendingVoice(): Promise<{ updated: number; pending: number }> {
  const waiting = db.select().from(costs).where(eq(costs.pending, true)).orderBy(desc(costs.createdAt)).limit(REFRESH_LIMIT).all();
  const results = await Promise.all(
    waiting.map(async (row) => {
      if (!row.externalId) return row;
      try {
        const conversation = await fetchConversation(row.externalId, AbortSignal.timeout(10_000));
        recordVoiceBilling(row.sessionId, row.externalId, readVoiceBilling(conversation));
      } catch (err) {
        console.error("could not check a voice cost", err instanceof Error ? err.message : err);
      }
      return db.select().from(costs).where(eq(costs.id, row.id)).get();
    }),
  );
  return {
    updated: results.filter((r, i) => r && (r.pending !== waiting[i].pending || r.costUsd !== waiting[i].costUsd)).length,
    pending: results.filter((r) => r?.pending).length,
  };
}

/* ---------- Reading ---------- */

type Call = { id: string; persona: string | null; conversationId: string | null; report: string | null; status: string };

/** The cost of each call, by call id. */
export function costsByCall(calls: Call[]): Map<string, CallCost> {
  const rows = new Map<string, CostRow[]>();
  const ids = calls.map((c) => c.id);
  for (let i = 0; i < ids.length; i += 500) {
    for (const r of db.select().from(costs).where(inArray(costs.sessionId, ids.slice(i, i + 500))).all()) {
      rows.set(r.sessionId, [...(rows.get(r.sessionId) ?? []), r]);
    }
  }
  return new Map(
    calls.map((c) => [
      c.id,
      breakdown(rows.get(c.id) ?? [], {
        hasPerson: Boolean(c.persona),
        called: Boolean(c.conversationId) || c.status !== "setup",
        scored: Boolean(c.report),
      }),
    ]),
  );
}
