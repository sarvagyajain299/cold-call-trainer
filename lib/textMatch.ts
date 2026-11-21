// Shared word tools for the answer bank, the live highlight and the fact check.
// Pure and safe to import from client components. Nothing here is specific to one project or offer.

const STOP = new Set(
  (
    "a an the and or but if so then than that this these those it its it's is are was were be been being am i me my mine you your yours " +
    "he she him her his they them their we us our to of in on at by for with from as into about up down out over " +
    "do does did doing done have has had having will would shall should can could may might must just also only even very really " +
    "okay ok yes yeah no not hmm see actually like well oh tell one thing another first last now what which when where why whom whose " +
    "there here any some all each every both few more most other such own same too s t don't i'm you're it's that's let let's get got " +
    "say said mean think go going come want how after before please"
  )
    .split(/\s+/)
    .filter(Boolean),
);

/** Topic groups: different words for the same worry. A message that hits a group gets the group's tag (e.g. "#cost"). */
export const CONCEPTS: Record<string, string[]> = {
  cost: ["cost", "price", "pricing", "charge", "pay", "payment", "paid", "fee", "much", "money", "dirham", "aed", "dollar", "pound", "euro", "expensive", "cheap", "budget", "rate", "afford", "spend", "invoice"],
  renew: ["renew", "renewal", "yearly", "annual", "annually", "year", "monthly", "month", "recurring", "subscription", "again"],
  update: ["update", "change", "edit", "maintain", "maintenance", "fix", "manage"],
  contract: ["contract", "commit", "commitment", "lock", "cancel", "sign", "agreement", "retainer", "compulsory", "mandatory", "obligation", "term"],
  trust: ["trust", "scam", "surprise", "burn", "guarantee", "real", "legit", "fake", "sure", "safe", "risk", "proof", "disappear", "cheat", "know"],
  process: ["process", "step", "long", "deliver", "delivery", "ready", "setup", "start", "work", "happen", "need", "week"],
  send: ["email", "send", "whatsapp", "message", "info", "information", "brochure", "link", "detail"],
  busy: ["busy", "time", "minute", "later", "meeting", "driving", "job"],
  have: ["already", "someone", "agency", "guy", "provider", "current"],
  interest: ["interest", "interested"],
};

const CONCEPT_OF = new Map<string, string>();
for (const [tag, words] of Object.entries(CONCEPTS)) for (const w of words) CONCEPT_OF.set(stem(w), `#${tag}`);

/** Very light stemming, enough to make "charges", "charged" and "charge" the same word. */
export function stem(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

export function words(text: string): string[] {
  return text.toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9][a-z0-9']*/g) ?? [];
}

/** Content words (stemmed) plus topic tags. Order kept, duplicates removed. */
export function keywords(text: string): string[] {
  const out = new Set<string>();
  for (const raw of words(text)) {
    if (STOP.has(raw) || raw.length < 2) continue;
    const s = stem(raw);
    if (!s || STOP.has(s)) continue;
    out.add(s);
    const c = CONCEPT_OF.get(s);
    if (c) out.add(c);
  }
  return [...out];
}

export const isTag = (k: string) => k.startsWith("#");

export function sentences(text: string): string[] {
  // Split after . ? ! followed by a space, so "4.9 stars" and "1,000.50" stay whole.
  return text.split(/(?<=[.?!])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** The question part of a prospect's line: the sentences that end in "?", or the first sentence if none do. */
export function questionPart(text: string, max = 160): string {
  const all = sentences(text.replace(/\s+/g, " ").replace(/\.\.\.+/g, ","));
  const qi = all.map((s, i) => (s.endsWith("?") ? i : -1)).filter((i) => i >= 0).slice(-2);
  let pick = qi.length > 0 ? qi.map((i) => all[i]).join(" ") : (all[0] ?? text);
  // "Is that fine?" means nothing alone: keep the sentence before it.
  if (qi.length > 0 && pick.split(/\s+/).length < 6 && qi[0] > 0) pick = `${all[qi[0] - 1]} ${pick}`;
  return pick.length > max ? `${pick.slice(0, max - 1).trimEnd()}…` : pick;
}

/** Overlap of two keyword lists, relative to the shorter one. 0 to 1. */
export function overlap(a: string[], b: string[]): { shared: number; ratio: number } {
  const B = new Set(b);
  const shared = a.filter((k) => B.has(k)).length;
  const min = Math.min(a.length, b.length);
  return { shared, ratio: min === 0 ? 0 : shared / min };
}

/** FNV-1a, for short stable keys. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
