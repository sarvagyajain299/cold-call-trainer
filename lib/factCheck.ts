// Finds numbers and promises in a line that the project's own facts do not back up.
// The coach and the AI sometimes invent policies ("small changes are free"). Those must be checked by the user before
// they are said to a real prospect. Pure and free; it errs on the side of flagging.

import { stem, words } from "@/lib/textMatch";

const NUMBER_WORDS: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
  fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70", eighty: "80", ninety: "90",
  hundred: "100", thousand: "1000",
};

/** Phrases that commit the seller to something. Longest first so "no cost" wins over "cost". */
const PROMISES = [
  "money back", "pay only after", "only after", "pay after", "nothing to pay", "no cost", "no charge", "no contract", "no retainer",
  "cancel anytime", "any time", "anytime", "same day", "free", "included", "include", "including", "guarantee", "guaranteed",
  "refund", "unlimited", "within", "fixed", "never",
].sort((a, b) => b.length - a.length);

function numbersIn(text: string): string[] {
  const out: string[] = [];
  // Call-back times and the length of the call ("30 seconds", "two minutes") are not policies.
  const clean = text
    .replace(/\b(?:at|around|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, " ")
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, " ")
    .replace(/\b(?:\d+|a|one|two|three|five|ten|fifteen|twenty|thirty)\s+(?:seconds?|secs?|minutes?|mins?)\b/gi, " ");
  for (const m of clean.matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.push(m[0].replace(/,/g, "").replace(/\.0+$/, ""));
  for (const w of words(clean)) if (NUMBER_WORDS[w]) out.push(NUMBER_WORDS[w]);
  return out;
}

/** "include", "included" and "including" are the same promise. */
const same = (word: string | undefined, want: string) => word !== undefined && (word === want || stem(word) === stem(want));

/**
 * The words of each sentence (or line) of the project that contains the phrase, so "free preview" does not vouch
 * for "small changes are free", but "price including domain, hosting and updates" does vouch for "updates are included".
 */
function contexts(projectText: string, phrase: string[]): Set<string>[] {
  const out: Set<string>[] = [];
  for (const part of projectText.split(/\n|(?<=[.?!;])\s+/)) {
    const tokens = words(part);
    for (let i = 0; i + phrase.length <= tokens.length; i++) {
      if (phrase.every((p, j) => same(tokens[i + j], p))) {
        out.push(new Set(tokens.filter((w, k) => w.length > 3 && (k < i || k >= i + phrase.length)).map(stem)));
        break;
      }
    }
  }
  return out;
}

export type Claim = { kind: "number" | "promise"; text: string };

/** Every number or promise in `line` that `projectText` (offer + price + facts) does not contain. */
export function uncheckedClaims(line: string, projectText: string): Claim[] {
  const claims: Claim[] = [];
  const known = new Set(numbersIn(projectText));
  for (const n of new Set(numbersIn(line))) if (!known.has(n)) claims.push({ kind: "number", text: n });

  const lineTokens = words(line);
  const used = new Set<number>();
  for (const p of PROMISES) {
    const phrase = p.split(" ");
    for (let i = 0; i + phrase.length <= lineTokens.length; i++) {
      if (used.has(i) || !phrase.every((w, j) => same(lineTokens[i + j], w))) continue;
      for (let j = 0; j < phrase.length; j++) used.add(i + j);
      const near = [...lineTokens.slice(Math.max(0, i - 3), i), ...lineTokens.slice(i + phrase.length, i + phrase.length + 3)]
        .filter((w) => w.length > 3)
        .map(stem);
      const backed = contexts(projectText, phrase).some((ctx) => near.some((w) => ctx.has(w)));
      if (!backed) {
        const snippet = lineTokens.slice(Math.max(0, i - 3), i + phrase.length + 2).join(" ");
        claims.push({ kind: "promise", text: snippet });
      }
    }
  }
  return claims;
}

/** The numbers in a line, for spotting answers that disagree. */
export function numbersOf(line: string): string[] {
  return [...new Set(numbersIn(line))].sort();
}
