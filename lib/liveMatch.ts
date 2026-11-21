// Live highlight during a call: which saved answer fits what the prospect just said, and where the user is in the script.
// Runs in the browser on every message, so it must be fast, free and never throw.

import { isTag, keywords, overlap, sentences } from "@/lib/textMatch";

export type Matchable = { key: string; keywords: string[] };

const OBJECTION_PHRASES = [
  "not interested", "no interest", "already have", "already got", "already use", "send me", "email me", "how much", "too expensive",
  "no time", "busy", "call me later", "call back", "not now", "no budget", "we're fine", "we are fine", "who is this", "who are you",
  "where are you calling", "how did you get", "not looking", "no need", "don't need",
];
const QUESTION_START = /^(?:what|why|how|who|when|where|which|is|are|do|does|did|can|could|will|would|should|so|and what|and how|but what|but how)\b/i;

/** Is this line worth looking up? A question, or a common brush-off. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.toLowerCase();
  if (t.includes("?")) return true;
  if (OBJECTION_PHRASES.some((p) => t.includes(p))) return true;
  return sentences(text).some((s) => QUESTION_START.test(s.trim()));
}

/** Rare words count more than common ones (a topic tag counts half a word). */
function weights(entries: Matchable[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const e of entries) for (const k of new Set(e.keywords)) df.set(k, (df.get(k) ?? 0) + 1);
  const n = Math.max(1, entries.length);
  const w = new Map<string, number>();
  for (const [k, d] of df) w.set(k, Math.log(1 + n / d) * (isTag(k) ? 0.5 : 1));
  return w;
}

function score(msg: Set<string>, e: Matchable, w: Map<string, number>): number {
  let hit = 0;
  let total = 0;
  let words = 0;
  for (const k of e.keywords) {
    const kw = w.get(k) ?? 1;
    total += kw;
    if (msg.has(k)) {
      hit += kw;
      if (!isTag(k)) words += 1;
    }
  }
  // At least one real word in common; a shared topic alone is not enough.
  if (total === 0 || words === 0) return 0;
  let msgTotal = 0;
  for (const k of msg) msgTotal += w.get(k) ?? 1;
  // Mostly "how much of the saved question did they say", plus a little "how much of what they said is about it",
  // so a long, specific match beats a short, vague one.
  return 0.7 * (hit / total) + 0.3 * (hit / Math.max(msgTotal, hit));
}

export const MIN_SCORE = 0.35;
const MARGIN = 0.08;

/**
 * The best entry for a prospect line, or null when nothing fits clearly. Each question in the line is tried on its
 * own, so "No retainer, fine. But what does one small change cost? Anyway, send it" finds the small-change answer.
 */
export function matchAnswer<T extends Matchable>(text: string, entries: T[]): { entry: T; score: number } | null {
  if (!text.trim() || entries.length === 0) return null;
  const w = weights(entries);
  const parts = sentences(text);
  const questions = parts.filter((s) => s.includes("?"));
  const tries = [...(questions.length > 0 ? questions : []), text];

  let best: { entry: T; score: number } | null = null;
  let second = 0;
  for (const part of tries) {
    const msg = new Set(keywords(part));
    if (msg.size === 0) continue;
    const ranked = entries.map((e) => ({ entry: e, score: score(msg, e, w) })).sort((a, b) => b.score - a.score);
    const top = ranked[0];
    if (!top || top.score < MIN_SCORE) continue;
    const runnerUp = ranked.find((r) => r.entry.key !== top.entry.key)?.score ?? 0;
    if (top.score - runnerUp < MARGIN) continue;
    if (!best || top.score > best.score) {
      best = top;
      second = runnerUp;
    }
    // A question that matches clearly wins over the whole-line try.
    if (part !== text) break;
  }
  return best && best.score - second >= MARGIN ? best : null;
}

/**
 * Where the user is in the script, from their own words. Moves forward only, at most two steps at a time,
 * so a stray word never jumps the highlight around.
 */
export function nextScriptStep(userText: string, steps: string[][], current: number): number {
  const said = keywords(userText).filter((k) => !isTag(k));
  if (said.length < 2) return current;
  let best = current;
  let bestShared = 0;
  for (let i = current; i < Math.min(steps.length, current + 3); i++) {
    const stepWords = keywords(steps[i].join(" ")).filter((k) => !isTag(k));
    const o = overlap(said, stepWords);
    if (o.shared >= 2 && o.ratio >= 0.3 && o.shared > bestShared) {
      best = i;
      bestShared = o.shared;
    }
  }
  // Having said a step means the next one is what to read now.
  return best === current && bestShared === 0 ? current : Math.min(best + 1, steps.length - 1);
}
