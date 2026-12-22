/** The accents we have real voices for. */
export const ACCENTS = ["indian", "pakistani", "arabic", "filipino", "british", "american", "australian"] as const;
export type Accent = (typeof ACCENTS)[number];

export const ACCENT_LABELS: Record<Accent, string> = {
  indian: "Indian",
  pakistani: "Pakistani",
  arabic: "Arabic",
  filipino: "Filipino",
  british: "British",
  american: "American",
  australian: "Australian",
};

// How often each background comes up in Gulf cities, where most people are from somewhere else. A rough guess, easy to change.
const GULF_MIX: [Accent, number][] = [["indian", 30], ["arabic", 25], ["pakistani", 20], ["filipino", 15], ["british", 10]];

/** A random background for a person in a Gulf city, so Claude does not keep inventing the same few types. */
export function rollGulfAccent(random = Math.random): Accent {
  let r = random() * GULF_MIX.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [accent, weight] of GULF_MIX) if ((r -= weight) < 0) return accent;
  return GULF_MIX[0][0];
}
