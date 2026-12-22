import { describe, expect, it, vi } from "vitest";

// persona.ts creates an Anthropic client at import time; keep the test offline.
vi.mock("@/lib/anthropic", () => ({ anthropic: {}, PERSONA_MODEL: "test" }));
const askClaude = vi.hoisted(() => vi.fn());
vi.mock("@/lib/askClaude", () => ({ askClaude }));

import { buildAgentPrompt, generatePersona, personaSchema, rollDials, type Persona } from "./persona";

const persona: Persona = {
  name: "Sarah Collins",
  gender: "female",
  age: 47,
  role: "Practice owner",
  businessName: "Collins Family Dental",
  city: "Leeds",
  country: "United Kingdom",
  region: "UK",
  accent: "Yorkshire",
  voiceAccent: "british",
  voiceBrief: "mid-40s, warm, quick pace, Yorkshire",
  pickupLine: "Collins Dental, Sarah speaking.",
  situation: { where: "at reception", doing: "sorting patient files", whoIsAround: "a nurse", soundscape: "phones", minutesAvailable: 2 },
  emotion: { moodNow: "frazzled after a no-show", stress: 7, underlyingFeeling: "annoyed at the interruption" },
  personality: {
    traits: ["direct", "practical"],
    directness: "Says no plainly.",
    phoneStyle: "clipped",
    coldCallHistory: "Gets three a week.",
    accentReaction: "Asks for repeats if unclear.",
  },
  business: {
    currentSetup: "Old website",
    realPainPoints: ["empty Tuesday slots"],
    fitWithOffer: "Partial",
    budgetReality: "tight",
    decisionAuthority: "She decides",
  },
  interruption: "A patient walks up: 'One second, love, take a seat.'",
  objections: [{ objection: "We already have a guy", realReason: "loyalty", softensIf: "clear proof of results" }],
  dynamics: {
    interestStart: 2,
    trustStart: 3,
    warmsUpWhen: ["caller is specific"],
    coolsDownWhen: ["caller rambles"],
    hangsUpWhen: ["asked to repeat three times"],
    bestRealisticOutcome: "callback",
  },
};

describe("rollDials", () => {
  it("keeps brutal calls less open than easy calls over many rolls", () => {
    const avg = (d: "easy" | "brutal") =>
      Array.from({ length: 300 }, () => rollDials(d).openness).reduce((a, b) => a + b, 0) / 300;
    expect(avg("brutal")).toBeLessThan(avg("easy"));
  });

  it("stays inside documented ranges", () => {
    for (let i = 0; i < 200; i++) {
      const d = rollDials("realistic");
      expect(d.openness).toBeGreaterThanOrEqual(2);
      expect(d.openness).toBeLessThanOrEqual(7);
      expect(d.mood).toBeGreaterThanOrEqual(-5);
      expect(d.mood).toBeLessThanOrEqual(5);
    }
  });
});

describe("realism dials", () => {
  const rolls = Array.from({ length: 2000 }, () => rollDials("realistic"));
  const share = (ok: (d: (typeof rolls)[number]) => boolean, of = rolls) => of.filter(ok).length / of.length;

  it("gives every kind of objection and both kinds of mood", () => {
    for (const kind of ["one", "hidden", "several"] as const) expect(share((d) => d.objections === kind)).toBeGreaterThan(0.15);
    for (const cause of ["clear", "unclear"] as const) expect(share((d) => d.moodCause === cause)).toBeGreaterThan(0.25);
  });

  it("interrupts distracted people more often than attentive ones", () => {
    const by = (a: string) => share((d) => d.interrupted, rolls.filter((d) => d.attention === a));
    expect(by("full")).toBeLessThan(by("split"));
    expect(by("full")).toBeGreaterThan(0);
    expect(by("minimal")).toBeLessThan(0.75);
  });

  const preset = { id: "p", name: "Websites", offer: "Websites", price: "", idealCustomer: "", callGoal: "Send a preview", createdAt: 1 };
  const create = (dials: Partial<ReturnType<typeof rollDials>>) => {
    askClaude.mockReset().mockResolvedValue(persona);
    return generatePersona({ sessionId: "s", preset, profile: "Dentist in Leeds", difficulty: "realistic", dials: { ...rollDials("realistic"), ...dials }, recent: [] });
  };

  it("asks Claude for what was rolled and keeps it for the live call", async () => {
    const p = await create({ objections: "one", moodCause: "unclear", interrupted: true, attention: "minimal" });
    const { content } = askClaude.mock.calls[0][0] as { content: string };
    expect(content).toContain("Objections: exactly 1");
    expect(content).toContain("Cause of the mood: unclear");
    expect(content).toContain("Interrupted during the call: yes");
    expect(p.behaviour).toEqual({ attention: "minimal", objections: "one" });
    expect(buildAgentPrompt(p, "realistic")).toContain("One second, love");
  });

  it("never plays an interruption that was not rolled", async () => {
    const p = await create({ interrupted: false });
    expect(p.interruption).toBe("");
    expect(buildAgentPrompt(p, "realistic")).not.toContain("pulls you away");
  });

  it("tells the voice to keep hidden objections back", async () => {
    const hidden = buildAgentPrompt(await create({ objections: "hidden" }), "realistic");
    expect(hidden).toContain("(secret)");
    expect(hidden).toContain("Never bring one up yourself");
    expect(hidden).not.toContain("Objections that arise naturally");
    expect(hidden).not.toContain("Raise them in your own words");
  });

  it("still works for people saved before these existed", () => {
    const { interruption, voiceAccent, ...old } = persona;
    expect(interruption && voiceAccent).toBeTruthy();
    const prompt = buildAgentPrompt(old, "realistic");
    expect(prompt).toContain("Raise them in your own words");
    expect(prompt).not.toMatch(/undefined|pulls you away/);
  });
});

describe("generatePersona", () => {
  it("says where the trainee calls from instead of always calling it a foreign call", async () => {
    askClaude.mockResolvedValue(persona);
    const preset = { id: "p", name: "Websites", offer: "Websites", price: "", idealCustomer: "", callGoal: "Send a preview", createdAt: 1 };
    await generatePersona({ sessionId: "s", preset, profile: "Cleaning company in Dubai", difficulty: "realistic", dials: rollDials("realistic"), recent: [] });
    const { content } = askClaude.mock.calls[0][0] as { content: string };
    expect(content).toContain("calling from, Dubai, United Arab Emirates");
    expect(content).toContain("ordinary local call");
    expect(content).not.toContain("outside the prospect's country");
  });

  it("passes on the rolled background for people in the Gulf", async () => {
    askClaude.mockReset().mockResolvedValue(persona);
    const preset = { id: "p", name: "Websites", offer: "Websites", price: "", idealCustomer: "", callGoal: "Send a preview", createdAt: 1 };
    await generatePersona({ sessionId: "s", preset, profile: "Clinic in Dubai", difficulty: "easy", dials: { ...rollDials("easy"), gulfBackground: "filipino" }, recent: [] });
    expect((askClaude.mock.calls[0][0] as { content: string }).content).toContain("make their background filipino");
  });
});

describe("buildAgentPrompt", () => {
  const prompt = buildAgentPrompt(persona, "realistic");

  it("tells the agent who it is and to use end_call to hang up", () => {
    expect(prompt).toContain("Sarah Collins");
    expect(prompt).toContain("end_call");
  });

  it("includes how to react to garbled speech", () => {
    expect(prompt).toMatch(/Sorry, what was that/);
  });

  it("forbids revealing it is an AI", () => {
    expect(prompt).toMatch(/Never say or hint that you are an AI/);
  });
});

describe("personaSchema", () => {
  it("accepts a complete persona", () => {
    expect(personaSchema.safeParse(persona).success).toBe(true);
  });

  it("rejects an unknown region", () => {
    expect(personaSchema.safeParse({ ...persona, region: "MARS" }).success).toBe(false);
  });
});
