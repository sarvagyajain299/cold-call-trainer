import { ACCENTS, type Accent } from "@/lib/accents";
import type { Persona } from "@/lib/persona";

type Pool = Record<Persona["gender"], readonly string[]>;

// ElevenLabs Voice Library voices, chosen by ear on 2026-12-22. They must be saved to the account's My Voices.
export const VOICES: Record<Accent, Pool> = {
  indian: {
    male: ["w2VczpnpJO48HDyBg1xV" /* Amay */, "NDicFSXTns4uwbJeMzwi" /* Mani Paaji */],
    female: ["hdeTZoQfpgygSQ6gvmZH" /* Pooja */, "j82rLDtCRC2ARXPn5CQB" /* Shivani */],
  },
  pakistani: {
    male: ["512Jeow4Rpsq80q0SYn7" /* moiz */, "jlp2dDHpHym92NoT9Q6n" /* Ghulam Shabbir */],
    female: ["HHJcozd8AgLT2VmACyDV" /* Huda */, "aQLnnbQ6J7JYyvxnNgjx" /* Eman */],
  },
  arabic: {
    male: ["7UsSKSrq1KQIERpStCBd" /* Rayan */, "Os2frcqCuUz8b9F93RuI" /* Mahmoud */],
    female: ["aCChyB4P5WEomwRsOKRh" /* Salma */, "mIUTKQ3aWfd7udZmS50z" /* Laloosh */],
  },
  filipino: {
    male: ["YpuxSUi7psoDgvAV26Mv" /* Elijah */, "iSwrnpET4L5IyyN7X7UT" /* Rye */],
    female: ["j8VqXhFNwBvLcNQfVdsT" /* Mel */, "XeomjLZoU5rr4yNIg16w" /* Maia */],
  },
  british: {
    male: ["tfsEebr1nWcNraaptkk3" /* Willem */, "3f6pec3wODJsjTqtcNI2" /* Ricky */],
    female: ["DcADU5DwsQtYalQf4OwN" /* Eleanor */, "k3aBLZ4CYlclaAsNbEhg" /* Lucy */],
  },
  american: {
    male: ["MLmBbCIDVDZvIlWwWvFk" /* Jacob */, "dI86NuM8tNJHpz7JnltZ" /* Mark */],
    female: ["Rv3wiuHHQq0rSS4QVaQ8" /* Tawny */, "v8vxwkdYqJX2eViRffhj" /* Tatiana */],
  },
  australian: {
    male: ["hIreuBly94QFepU63yel" /* Scotty */, "pDoe9k94N27tidKG2ssb" /* David V */],
    female: ["w9rPM8AIZle60Nbpw7nl" /* Kate */, "bnr31VMIPcsgqWJQh7Fs" /* Bec */],
  },
};

// Used when an accent voice is not available. These come with every ElevenLabs account.
const FALLBACK: Pool = {
  male: ["JBFqnCBsd6RMkjVDRZzb" /* George */, "onwK4e9ZLuTAKqWW03F9" /* Daniel */],
  female: ["EXAVITQu4vr4xnSDxMaL" /* Sarah */, "XB0fDUnXU5powFXDhCwa" /* Charlotte */],
};

// A small, stable string hash (FNV-1a), so the same person always gets the same voice.
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

type Speaker = Pick<Persona, "gender" | "name" | "city" | "region" | "accent" | "voiceAccent">;

const REGION_ACCENT: Record<Persona["region"], Accent> = {
  US: "american", UK: "british", AU: "australian", GCC: "arabic", EU: "british", OTHER: "american",
};

/** People saved before accents had voices only have a written description, so read it from there. */
export function accentOf(p: Pick<Persona, "region" | "accent" | "voiceAccent">): Accent {
  if (p.voiceAccent) return p.voiceAccent;
  const text = p.accent.toLowerCase();
  const named = ACCENTS.map((accent) => ({ accent, at: text.indexOf(accent) })).filter((m) => m.at >= 0);
  // "Pakistani-accented English, mixed with Indian phrases": the one named first is the main one.
  return named.sort((a, b) => a.at - b.at)[0]?.accent ?? REGION_ACCENT[p.region];
}

const choose = (pool: Pool, p: Speaker) => pool[p.gender][hash(`${p.name}|${p.city}`) % pool[p.gender].length];

export const pickVoice = (p: Speaker): string => choose(VOICES[accentOf(p)], p);
export const fallbackVoice = (p: Speaker): string => choose(FALLBACK, p);

/** The person's voice, or a standard one when ElevenLabs says theirs is not available. A slow or failed check keeps theirs. */
export async function usableVoice(p: Speaker, apiKey: string): Promise<string> {
  const voice = pickVoice(p);
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/voices/${voice}`, {
      headers: { "xi-api-key": apiKey },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok || !(await res.text()).includes("voice_not_found")) return voice;
  } catch {
    return voice;
  }
  console.error(`voice ${voice} (${accentOf(p)}) is not in My Voices, using a standard voice`);
  return fallbackVoice(p);
}
