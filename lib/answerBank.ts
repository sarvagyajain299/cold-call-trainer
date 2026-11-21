// The answer bank: every question or objection the user handled badly in this project's calls, with the best answer
// to read out. Built by code from scorecards and lessons (free, no AI), then the user's own edits are laid on top.
// Pure and safe to import from client components. Works the same for every project.

import { numbersOf, uncheckedClaims, type Claim } from "@/lib/factCheck";
import { hash, isTag, keywords, overlap, questionPart, sentences } from "@/lib/textMatch";

export type BankStatus = "ok" | "check" | "no_answer" | "conflict";
export type BankOrigin = "lesson" | "objection" | "yours" | "moment" | "signal" | "unanswered" | "sheet" | "mine";

export type BankEntry = {
  key: string;
  question: string;
  answer: string;
  keywords: string[];
  /** The calls this came up in, newest first. */
  sources: { sessionId: string; date: number }[];
  status: BankStatus;
  claims: Claim[];
  origin: BankOrigin;
  edited: boolean;
};

export type Overlay = {
  removed: string[];
  edited: Record<string, { question: string; answer: string; triggers?: string[] }>;
  mine: { key: string; question: string; answer: string; triggers?: string[] }[];
  /** key → hash of the exact answer the user approved. Editing the answer needs a new approval. */
  approved: Record<string, string>;
  /** Keys the user has already looked at after a call (kept, edited, approved). They are not asked about again. */
  reviewed: string[];
};

export const emptyOverlay = (): Overlay => ({ removed: [], edited: {}, mine: [], approved: {}, reviewed: [] });

export function normalizeOverlay(raw: unknown): Overlay {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Overlay>;
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  const triggers = (x: unknown) => (Array.isArray(x) ? x.filter((t): t is string => typeof t === "string") : undefined);
  const edited: Overlay["edited"] = {};
  for (const [k, v] of Object.entries(o.edited ?? {})) {
    if (v && typeof v === "object") edited[k] = { question: str(v.question), answer: str(v.answer), triggers: triggers(v.triggers) };
  }
  return {
    removed: Array.isArray(o.removed) ? o.removed.filter((k): k is string => typeof k === "string") : [],
    edited,
    mine: Array.isArray(o.mine)
      ? o.mine.filter((m) => m && typeof m.key === "string").map((m) => ({ key: m.key, question: str(m.question), answer: str(m.answer), triggers: triggers(m.triggers) }))
      : [],
    approved: Object.fromEntries(Object.entries(o.approved ?? {}).filter(([, v]) => typeof v === "string")) as Record<string, string>,
    reviewed: Array.isArray(o.reviewed) ? o.reviewed.filter((k): k is string => typeof k === "string") : [],
  };
}

/** Answers this call added that the user has not looked at yet: shown on the scorecard. */
export function newFromCall(bank: BankEntry[], sessionId: string, overlay: Overlay): BankEntry[] {
  const seen = new Set(overlay.reviewed);
  return bank.filter((e) => e.origin !== "sheet" && e.origin !== "mine" && !seen.has(e.key) && e.sources.some((s) => s.sessionId === sessionId));
}

type Turn = { role: "trainee" | "prospect"; text: string; t: number };

export type CallInput = {
  sessionId: string;
  createdAt: number;
  personaName: string;
  businessName?: string;
  analysis: {
    objections: { timeSecs: number; quote: string; score: number; betterResponse: string }[];
    missedSignals: { timeSecs: number; quote: string; whatToDo: string }[];
    moments: { timeSecs: number; speaker: string; quote: string; kind: string; betterLine: string }[];
  };
  transcript: Turn[];
};

export type LessonInput = { sessionId: string; prospectQuestion: string; modelLine: string };

export type BankInput = {
  calls: CallInput[];
  lessons: LessonInput[];
  /** Generic objection replies from the cheat sheet ("they" → "you"). */
  sheetObjections: { they: string; you: string }[];
  overlay: Overlay;
  /** Offer + price + facts: the only things the user has said are true. */
  projectText: string;
};

// Topics worth an answer even when the coach did not flag them. Small talk is skipped.
const SERIOUS = new Set(["#cost", "#renew", "#contract", "#trust", "#process", "#update"]);
const RANK: Record<BankOrigin, number> = { mine: 0, lesson: 1, objection: 2, yours: 3, moment: 4, signal: 5, unanswered: 6, sheet: 7 };

/** Your own reply scored this well or better: it is worth keeping as the answer, in your own words. */
export const GOOD_SCORE = 7;

const answerHash = (a: string) => hash(a.trim().toLowerCase());

/** Replace the prospect's name and business with placeholders, so nothing shows who was called. */
function masker(call: CallInput) {
  const names = [call.personaName, call.personaName.split(" ")[0]].filter((n) => n && n.length > 1);
  const biz = call.businessName?.trim();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (text: string) => {
    let out = text;
    if (biz) out = out.replace(new RegExp(esc(biz), "gi"), "[Business]");
    for (const n of names) out = out.replace(new RegExp(`\\b${esc(n)}\\b`, "gi"), "[Name]");
    return out;
  };
}

/** A coach answer, without stage directions like "(Said at 256s, before he left)". */
function cleanAnswer(text: string): string {
  return text.replace(/^\s*\([^)]*\)\s*/, "").replace(/\s+/g, " ").trim();
}

/** A long better line, cut to the sentences that answer this question. */
function focusAnswer(answer: string, qk: string[]): string {
  const parts = sentences(answer);
  if (parts.join(" ").split(/\s+/).length <= 25) return answer;
  const kept = parts.filter((s) => overlap(keywords(s).filter((k) => !isTag(k)), qk.filter((k) => !isTag(k))).shared > 0);
  return (kept.length > 0 ? kept : parts.slice(0, 2)).join(" ");
}

/** Your reply from the transcript, cut to what you can read out: the first three sentences, at most 45 words. */
function shortReply(text: string): string {
  const parts = sentences(text.replace(/\b(?:um+|uh+|erm+)\b,?\s*/gi, "").replace(/\s+/g, " ").trim()).slice(0, 3);
  const words = parts.join(" ").split(" ");
  return words.length > 45 ? `${words.slice(0, 45).join(" ")}…` : parts.join(" ");
}

/** A line the coach quoted inside advice, e.g. "Answer it directly: 'free for small changes, just WhatsApp me'". */
function quotedLine(advice: string): string | null {
  const m = [...advice.matchAll(/['"“‘]([^'"”’]{12,}?)['"”’]/g)].map((x) => x[1].trim()).filter((x) => x.split(/\s+/).length >= 4);
  return m.length > 0 ? m[0] : null;
}

type Candidate = { question: string; answer: string; origin: BankOrigin; sessionId: string; date: number };

function candidatesFor(call: CallInput, lessons: LessonInput[]): Candidate[] {
  const mask = masker(call);
  const out: Candidate[] = [];
  const add = (question: string, answer: string, origin: BankOrigin) => {
    const q = mask(questionPart(question));
    if (q) out.push({ question: q, answer: mask(cleanAnswer(answer)), origin, sessionId: call.sessionId, date: call.createdAt });
  };
  const misses = call.analysis.moments.filter((m) => m.kind === "miss" && m.speaker === "trainee" && m.betterLine.trim());
  const prospectBefore = (t: number) => [...call.transcript].reverse().find((x) => x.role === "prospect" && x.t <= t);

  for (const l of lessons.filter((l) => l.sessionId === call.sessionId)) if (l.prospectQuestion?.trim()) add(l.prospectQuestion, l.modelLine ?? "", "lesson");

  for (const o of call.analysis.objections) if (o.score <= 5) add(o.quote, o.betterResponse ?? "", "objection");

  // Answers you got right: keep your own words, so good replies are not lost.
  const replyAfter = (t: number) => {
    const asked = prospectBefore(t + 1);
    return call.transcript.find((x) => x.role === "trainee" && x.t > (asked?.t ?? t));
  };
  for (const o of call.analysis.objections) {
    if (o.score < GOOD_SCORE) continue;
    const reply = replyAfter(o.timeSecs);
    if (reply) add(o.quote, shortReply(reply.text), "yours");
  }
  for (const m of call.analysis.moments) {
    if (m.kind !== "win" || m.speaker !== "trainee" || !m.quote.trim()) continue;
    const turn = prospectBefore(m.timeSecs);
    if (!turn || !turn.text.includes("?")) continue;
    add(turn.text, m.quote.replace(/\s*\.\.\.\s*/g, " ").trim(), "yours");
  }

  for (const m of misses) {
    const turn = prospectBefore(m.timeSecs);
    if (!turn || !turn.text.includes("?")) continue;
    const q = questionPart(turn.text);
    const qk = keywords(q);
    // Only when the better line really answers that question, not the next thing they said.
    const qw = qk.filter((k) => !isTag(k));
    const shared = overlap(keywords(m.betterLine).filter((k) => !isTag(k)), qw).shared;
    if (shared < 2 || shared / Math.max(1, qw.length) < 0.25) continue;
    add(q, focusAnswer(m.betterLine, qk), "moment");
  }

  for (const s of call.analysis.missedSignals) {
    if (!s.quote.includes("?")) continue;
    const qk = keywords(questionPart(s.quote));
    const near = misses
      .filter((m) => Math.abs(m.timeSecs - s.timeSecs) <= 60)
      .map((m) => ({ m, o: overlap(keywords(m.betterLine), qk).shared }))
      .filter((x) => x.o >= 2)
      .sort((a, b) => b.o - a.o || Math.abs(a.m.timeSecs - s.timeSecs) - Math.abs(b.m.timeSecs - s.timeSecs))[0];
    const answer = near ? focusAnswer(near.m.betterLine, qk) : (quotedLine(s.whatToDo) ?? s.whatToDo);
    add(s.quote, answer, "signal");
  }

  // Serious questions the prospect asked that nothing above covers: listed so the user can write an answer.
  for (const turn of call.transcript.filter((t) => t.role === "prospect" && t.text.includes("?"))) {
    for (const q of turn.text.split(/(?<=\?)/).filter((x) => x.includes("?"))) {
      const qk = keywords(q);
      if (!qk.some((k) => SERIOUS.has(k))) continue;
      out.push({ question: mask(questionPart(q)), answer: "", origin: "unanswered", sessionId: call.sessionId, date: call.createdAt });
    }
  }
  return out;
}

function same(a: string[], b: string[]): boolean {
  const o = overlap(a, b);
  if (a.length === b.length && o.shared === a.length) return true; // the very same words, however few
  return o.shared >= 2 && o.ratio >= 0.6;
}

/** Looser: a topic tag and a real word in common. Used only to stop duplicate "no answer yet" entries. */
function covered(a: string[], b: string[]): boolean {
  const B = new Set(b);
  const shared = a.filter((k) => B.has(k));
  return shared.some(isTag) && shared.some((k) => !isTag(k)) && overlap(a, b).ratio >= 0.4;
}

/** Builds the bank for one project. Newest call first; within a call, lessons beat coach notes. */
export function buildAnswerBank(input: BankInput): BankEntry[] {
  const calls = [...input.calls].sort((a, b) => b.createdAt - a.createdAt);
  const cands = calls.flatMap((c) => candidatesFor(c, input.lessons));
  cands.sort((a, b) => b.date - a.date || RANK[a.origin] - RANK[b.origin]);

  type Group = { members: Candidate[]; kw: string[] };
  const groups: Group[] = [];
  const place = (c: Candidate, loose: boolean) => {
    const kw = keywords(c.question);
    if (kw.length === 0) return;
    const g = groups.find((g) => same(g.kw, kw) || (loose && covered(g.kw, kw)));
    if (g) g.members.push(c);
    else groups.push({ members: [c], kw });
  };
  // Answers first, so an unanswered question that an answer already covers joins it instead of standing alone.
  for (const c of cands.filter((c) => c.origin !== "unanswered")) place(c, false);
  for (const c of cands.filter((c) => c.origin === "unanswered")) place(c, true);
  for (const g of groups) g.members.sort((a, b) => b.date - a.date || RANK[a.origin] - RANK[b.origin]);

  const entries: BankEntry[] = [];
  for (const g of groups) {
    const answered = g.members.filter((m) => m.answer.trim());
    // An unanswered question alone only counts when the coach flagged it or it is about money, process, contract or trust.
    if (answered.length === 0 && !g.members.some((m) => m.origin !== "unanswered")) {
      if (!g.kw.some((k) => SERIOUS.has(k))) continue;
    }
    const best = answered[0] ?? g.members[0];
    const oldest = g.members[g.members.length - 1];
    const key = hash(`${oldest.sessionId}|${keywords(oldest.question).join(" ")}`);
    const sources = [...new Map(g.members.map((m) => [m.sessionId, { sessionId: m.sessionId, date: m.date }])).values()];
    const numberSets = new Set(answered.filter((m) => numbersOf(m.answer).length > 0).map((m) => numbersOf(m.answer).join(",")));
    entries.push({
      key,
      question: best.question,
      answer: best.answer,
      keywords: g.kw,
      sources,
      status: numberSets.size > 1 ? "conflict" : "ok",
      claims: [],
      origin: answered.length === 0 ? "unanswered" : best.origin,
      edited: false,
    });
  }

  // Generic replies from the cheat sheet, unless a real call already covers the same question.
  for (const o of input.sheetObjections) {
    if (!o.they.trim() || !o.you.trim()) continue;
    const kw = keywords(o.they);
    if (kw.length === 0 || entries.some((e) => same(e.keywords, kw))) continue;
    entries.push({ key: `sheet:${hash(o.they.toLowerCase())}`, question: o.they, answer: o.you, keywords: kw, sources: [], status: "ok", claims: [], origin: "sheet", edited: false });
  }

  // Keys must be unique (they are React keys and overlay ids). Order is stable, so a suffix stays stable too.
  const seen = new Map<string, number>();
  for (const e of entries) {
    const n = seen.get(e.key) ?? 0;
    seen.set(e.key, n + 1);
    if (n > 0) e.key = `${e.key}-${n}`;
  }

  return applyOverlay(entries, input.overlay, input.projectText);
}

/** The user's deletions, edits, own entries and approvals, then the fact check. */
export function applyOverlay(entries: BankEntry[], overlay: Overlay, projectText: string): BankEntry[] {
  const removed = new Set(overlay.removed);
  const out: BankEntry[] = [];
  const withTriggers = (q: string, triggers?: string[]) => [...new Set([...keywords(q), ...(triggers ?? []).flatMap((t) => keywords(t))])];

  // An edit whose entry got a new key (the bank changed how it groups questions) finds its entry again by wording,
  // so the user's own answers are never silently lost.
  const keys = new Set(entries.map((e) => e.key));
  const edits = { ...overlay.edited };
  for (const [key, ed] of Object.entries(overlay.edited)) {
    if (keys.has(key)) continue;
    const kw = keywords(ed.question);
    const home = entries.find((e) => !edits[e.key] && same(e.keywords, kw));
    if (home) edits[home.key] = ed;
  }

  for (const e of entries) {
    if (removed.has(e.key)) continue;
    const ed = edits[e.key];
    out.push(ed ? { ...e, question: ed.question, answer: ed.answer, keywords: withTriggers(ed.question, ed.triggers), edited: true, status: e.status === "conflict" ? "ok" : e.status } : e);
  }
  for (const m of overlay.mine) {
    if (removed.has(m.key)) continue;
    out.push({ key: m.key, question: m.question, answer: m.answer, keywords: withTriggers(m.question, m.triggers), sources: [], status: "ok", claims: [], origin: "mine", edited: true });
  }

  return out.map((e) => {
    if (!e.answer.trim()) return { ...e, status: "no_answer" as const, claims: [] };
    const approved = overlay.approved[e.key] === answerHash(e.answer);
    if (approved) return { ...e, status: "ok" as const, claims: [] };
    const claims = uncheckedClaims(e.answer, projectText);
    if (e.status === "conflict") return { ...e, claims };
    return { ...e, status: claims.length > 0 ? ("check" as const) : ("ok" as const), claims };
  });
}

export { answerHash };

/** Entries that can light up during a call: they have an answer to read. */
export const liveEntries = (bank: BankEntry[]) => bank.filter((e) => e.status !== "no_answer");
