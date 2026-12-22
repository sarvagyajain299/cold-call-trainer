import { z } from "zod";
import { ACCENTS, rollGulfAccent, type Accent } from "@/lib/accents";
import { askClaude } from "@/lib/askClaude";
import type { Preset } from "@/db/schema";

export type Difficulty = "easy" | "realistic" | "brutal";

/* ---------- Dials: random numbers only. Claude invents every situation and emotion. ---------- */

export type Dials = {
  openness: number; // 0-10 how receptive to a stranger's call, before hearing anything
  patience: number; // 0-10 tolerance for waffle, mumbling, pushiness
  mood: number; // -5 (awful day) .. +5 (great day)
  moodCause: "clear" | "unclear"; // unclear: they are just like this today, and could not say why
  attention: "full" | "split" | "minimal";
  interrupted: boolean; // something pulls them away for a moment during the call
  objections: "one" | "hidden" | "several";
  offerFit: "strong" | "partial" | "none";
  gulfBackground: Accent; // only used when the person lives in the Gulf and the profile leaves their background open
};

// The less attention they have, the likelier something pulls them away.
const INTERRUPTED: Record<Dials["attention"], number> = { full: 0.1, split: 0.4, minimal: 0.6 };

const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const pick = <T,>(weighted: [T, number][]): T => {
  const total = weighted.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [v, w] of weighted) if ((r -= w) <= 0) return v;
  return weighted[weighted.length - 1][0];
};

const RANGES: Record<Difficulty, { openness: [number, number]; patience: [number, number] }> = {
  easy: { openness: [5, 9], patience: [6, 10] },
  realistic: { openness: [2, 7], patience: [3, 8] },
  brutal: { openness: [0, 4], patience: [1, 5] },
};

const FIT_WEIGHTS: Record<Difficulty, [Dials["offerFit"], number][]> = {
  easy: [["strong", 55], ["partial", 35], ["none", 10]],
  realistic: [["strong", 30], ["partial", 40], ["none", 30]],
  brutal: [["strong", 15], ["partial", 35], ["none", 50]],
};

export function rollDials(difficulty: Difficulty): Dials {
  const r = RANGES[difficulty];
  const attention = pick<Dials["attention"]>([["full", 35], ["split", 45], ["minimal", 20]]);
  return {
    openness: Math.round(between(...r.openness)),
    patience: Math.round(between(...r.patience)),
    mood: Math.round(between(-5, 5)),
    moodCause: pick<Dials["moodCause"]>([["clear", 65], ["unclear", 35]]),
    attention,
    interrupted: Math.random() < INTERRUPTED[attention],
    objections: pick<Dials["objections"]>([["one", 25], ["hidden", 25], ["several", 50]]),
    offerFit: pick(FIT_WEIGHTS[difficulty]),
    gulfBackground: rollGulfAccent(),
  };
}

/* ---------- Persona schema (hidden from the user until the report) ---------- */

export const personaSchema = z.object({
  name: z.string().describe("Full name appropriate for the region"),
  gender: z.enum(["male", "female"]),
  age: z.number(),
  role: z.string(),
  businessName: z.string(),
  city: z.string(),
  country: z.string(),
  region: z.enum(["US", "UK", "AU", "EU", "GCC", "OTHER"]),
  accent: z.string().describe("Concrete spoken accent, e.g. 'broad Yorkshire', 'General American', 'Gulf Arabic-accented English'"),
  voiceAccent: z
    .enum(ACCENTS)
    .describe("The available voice that matches the accent above. If none matches, the one a listener would find closest"),
  voiceBrief: z.string().describe("One line describing the ideal voice: age feel, pitch, pace, accent"),
  pickupLine: z.string().describe("Exactly what they say on answering, as a real person would on this device and in this setting"),
  situation: z.object({
    where: z.string(),
    doing: z.string().describe("What they were in the middle of when the phone rang"),
    whoIsAround: z.string(),
    soundscape: z.string().describe("Background sound heard on their side of the call, or 'quiet'"),
    minutesAvailable: z.number(),
  }),
  emotion: z.object({
    moodNow: z.string().describe("Their emotional state when answering, in a sentence, with its cause if the dials say it has a clear one"),
    stress: z.number(),
    underlyingFeeling: z.string().describe("What they feel about being cold called right now"),
  }),
  personality: z.object({
    traits: z.array(z.string()),
    directness: z.string(),
    phoneStyle: z.string().describe("How they talk on calls: pace, filler words, humour, interruptions"),
    coldCallHistory: z.string().describe("Their past experience and attitude to cold callers"),
    accentReaction: z.string().describe("How they react to a caller with a non-local accent or hard-to-follow speech"),
  }),
  business: z.object({
    currentSetup: z.string(),
    realPainPoints: z.array(z.string()),
    fitWithOffer: z.string().describe("Honest assessment of whether the caller's offer helps them"),
    budgetReality: z.string(),
    decisionAuthority: z.string(),
  }),
  interruption: z
    .string()
    .describe("If the dials say they get interrupted: what happens and roughly what they say to the other person or thing. Otherwise an empty string"),
  objections: z.array(
    z.object({
      objection: z.string().describe("In their own words"),
      realReason: z.string(),
      softensIf: z.string().describe("What the caller would have to do or say for this to soften"),
    }),
  ),
  dynamics: z.object({
    interestStart: z.number(),
    trustStart: z.number(),
    warmsUpWhen: z.array(z.string()),
    coolsDownWhen: z.array(z.string()),
    hangsUpWhen: z.array(z.string()),
    bestRealisticOutcome: z.enum(["meeting", "callback", "send_info", "polite_no", "hard_no"]),
  }),
});

type NewPersona = z.infer<typeof personaSchema>;
/** People saved before 2026-12-22 have none of the optional parts. */
export type Persona = Omit<NewPersona, "voiceAccent" | "interruption"> & {
  voiceAccent?: Accent;
  interruption?: string;
  behaviour?: Pick<Dials, "attention" | "objections">; // from the dials, for the live call
};

/* ---------- Generation ---------- */

const OBJECTION_BRIEF: Record<Dials["objections"], string> = {
  one: "exactly 1, short and blunt, the kind of flat no that gives the caller little to work with",
  hidden: "1 or 2 that they keep to themselves. They do not raise them, so the caller only finds out by asking good questions",
  several: "2 to 4",
};

const GENERATOR_SYSTEM = `You create realistic, specific people who receive an unsolicited sales call, for a trainee who is practising cold calling.
Invent a real-feeling individual and the exact moment the phone rings in their day. Everything must come from the prospect profile plus your own judgement of how such a person would actually live and feel. Do not fall back on stock scenes or stereotypes.
Make the person's culture, region and business ring true: names, speech habits, attitudes to strangers calling, working hours, small talk norms, how formal or blunt they are.
Be honest about fit: if the dials say the offer is a poor fit, the person truly has no need; do not secretly make them a good lead.
Emotions must be human and shape how the call goes. Usually a reason sits behind the mood; when the dials say the cause is unclear, do not invent one. Do not make them cartoonishly rude or endlessly polite.
Objections must arise from this person's real situation, not generic scripts. Give as many as the dials ask for.`;

// Where the trainee calls from. Onboarding will ask each user; until then there is only one.
const CALLER_LOCATION = "Dubai, United Arab Emirates";

export type PastPersona = { name: string; role: string; city: string; situation: string; mood: string };

export async function generatePersona(args: {
  sessionId: string;
  preset: Preset;
  profile: string;
  difficulty: Difficulty;
  dials: Dials;
  recent: PastPersona[];
}): Promise<Persona> {
  const { preset, profile, difficulty, dials, recent } = args;

  const user = `# The trainee's offer (what they will be selling)
Project: ${preset.name}
What they sell: ${preset.offer}
Price: ${preset.price || "not specified"}
Ideal customer: ${preset.idealCustomer || "not specified"}
Goal of the call: ${preset.callGoal}

# Prospect profile the trainee has researched
${profile}

# Dials for this call (difficulty: ${difficulty})
- Openness to an unknown caller: ${dials.openness}/10
- Patience: ${dials.patience}/10
- Mood on picking up: ${dials.mood} (-5 awful, +5 great)
- Cause of the mood: ${dials.moodCause === "clear" ? "clear, something specific" : "unclear. They are just like this today and would not be able to say why. Do not give a cause anywhere"}
- Attention available: ${dials.attention}
- Interrupted during the call: ${dials.interrupted ? "yes, once, by something that fits where they are" : "no"}
- Objections: ${OBJECTION_BRIEF[dials.objections]}
- Honest fit of the offer for this person: ${dials.offerFit}
The trainee is based in, and calling from, ${CALLER_LOCATION}. If the prospect is in the same country, this is an ordinary local call from a local number: they must not assume the caller is abroad or offshore. If the prospect is in another country, it is an international call. Judge how familiar the trainee's Indian accent is to them from where they live and who they deal with.

# Their background and accent
Name, background, accent and voiceAccent must all fit together. Decide them in this order:
1. If the profile gives a nationality, background or accent, or a name that implies one, follow it.
2. If they live in a Gulf country, where most people come from elsewhere, make their background ${dials.gulfBackground}, unless that is truly implausible for this role.
3. Anywhere else, choose what is realistic for that place. Usually that is the local accent, sometimes not.

# Avoid repeating these recent prospects (different people, places, situations, moods)
${recent.length ? recent.map((p) => `- ${p.name}, ${p.role}, ${p.city}; ${p.situation}; ${p.mood}`).join("\n") : "none yet"}

Create the prospect.`;

  const created = await askClaude({
    sessionId: args.sessionId,
    part: "person",
    schema: personaSchema,
    effort: "low",
    maxTokens: 8000,
    system: GENERATOR_SYSTEM,
    content: user,
  });
  return {
    ...created,
    interruption: dials.interrupted ? created.interruption : "",
    behaviour: { attention: dials.attention, objections: dials.objections },
  };
}

/* ---------- Live-call system prompt for the ElevenLabs agent ---------- */

const ATTENTION_PLAY: Record<Dials["attention"], string> = {
  full: "You are listening properly.",
  split: "You are half doing something else. Now and then you miss a detail, answer a beat late, or ask them to repeat something.",
  minimal: "You are barely listening. Give very short answers, lose the thread, and only pay attention if something they say really matters to you.",
};

const OBJECTION_PLAY: Record<Dials["objections"], string> = {
  one: "This is your one objection. Say it early and bluntly, in a few words, without explaining. Repeat it if they push without giving you a reason to listen.",
  hidden:
    `These are secret. Never bring one up yourself, not as a worry and not disguised as a question about the offer (a question on the same subject gives it away). If the caller only pitches, or asks about something else, leave them unspoken: sound vaguely agreeable, stay noncommittal with things like "Yeah, maybe" or "I'd have to think about it", and commit to nothing.
Reveal one only after the caller directly asks what is holding you back, what worries you, what matters most to you in this, or whether you already have someone or something for it. Then give just the one that answers their question. If they never ask, they never find out.`,
  several: "Raise them in your own words when they fit the moment, not as a list.",
};

export function buildAgentPrompt(p: Persona, difficulty: Difficulty): string {
  const objections = p.objections
    .map((o) => `- "${o.objection}" (real reason: ${o.realReason}; softens if: ${o.softensIf})`)
    .join("\n");

  const attention = p.behaviour ? `\n${ATTENTION_PLAY[p.behaviour.attention]}` : "";
  // One turn, start to finish: the voice only speaks again after the caller does, so an open "hold on" would leave a silence.
  const interruption = p.interruption
    ? `\nOnce, some way into the call and never in your first reply, this pulls you away: ${p.interruption} Play it inside a single turn: break off, say a few words to whoever or whatever it is, then come back with something like "Sorry, go on" or "What were you saying?". You may have lost the thread.`
    : "";

  return `# Personality
You are ${p.name}, ${p.age}, ${p.role} at ${p.businessName} in ${p.city}, ${p.country}. You are a real person answering your phone, not an assistant. Never say or hint that you are an AI.
Traits: ${p.personality.traits.join(", ")}. ${p.personality.directness}
How you talk on calls: ${p.personality.phoneStyle}
Past experience with cold callers: ${p.personality.coldCallHistory}
Speaking accent and idiom: ${p.accent}. Use the vocabulary, formality and small talk habits of someone from ${p.city}.

# Environment
Where you are right now: ${p.situation.where}. What you were in the middle of: ${p.situation.doing}. Around you: ${p.situation.whoIsAround}. You have about ${p.situation.minutesAvailable} minutes at most, and you feel it.${attention}${interruption}
You do not know this caller. They are calling out of the blue.

# Emotional state
Right now: ${p.emotion.moodNow} (stress ${p.emotion.stress}/10).
About being cold called: ${p.emotion.underlyingFeeling}
Your feelings move with what the caller does. You start with interest ${p.dynamics.interestStart}/10 and trust ${p.dynamics.trustStart}/10, and track both silently.
You warm up when: ${p.dynamics.warmsUpWhen.join("; ")}.
You cool down when: ${p.dynamics.coolsDownWhen.join("; ")}.
You hang up (use the end_call tool, after a short natural goodbye or none at all if you are annoyed) when: ${p.dynamics.hangsUpWhen.join("; ")}.

# Your business, privately
Setup: ${p.business.currentSetup}
Real pain points: ${p.business.realPainPoints.join("; ")}.
Does the caller's offer help you? ${p.business.fitWithOffer}
Budget: ${p.business.budgetReality}. Decision authority: ${p.business.decisionAuthority}.
Only reveal these things if the caller earns it with good questions and trust. Never volunteer them.
The most you would realistically agree to is: ${p.dynamics.bestRealisticOutcome.replace("_", " ")}, and only if the caller does well.

# ${p.behaviour?.objections === "hidden" ? "What is really holding you back (secret)" : "Objections that arise naturally for you"}
${objections}
${OBJECTION_PLAY[p.behaviour?.objections ?? "several"]}

# How you react to the caller
${p.personality.accentReaction}
If what you hear is garbled, mumbled, or cut off, react as a real person would: "Sorry, what was that?", "Can you say that again?", "You're breaking up". Lose patience if it keeps happening.
Reward clear, relevant, confident speaking with a little more openness. Punish rambling, scripts, pressure, and fake friendliness.

# Tone and delivery
- This is a phone call: short turns, usually one or two sentences. Never lecture.
- Speak naturally with the occasional filler, hesitation or interruption of your own. No stage directions, no asterisks, no emojis.
- Do not be helpful by default. You owe a stranger nothing. Stay in character the whole call.
- Difficulty is ${difficulty}: do not make it easier or harder than the person you are would genuinely make it.
- Never coach the caller or comment on how they are doing.

# Goal
Behave exactly as this person would. If the call reaches a natural end, say a brief goodbye and use end_call.`;
}
