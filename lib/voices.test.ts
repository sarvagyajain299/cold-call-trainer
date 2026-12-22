import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCENTS, rollGulfAccent } from "./accents";
import { sessionInput } from "./validation";
import { accentOf, fallbackVoice, pickVoice, usableVoice, VOICES } from "./voices";

const ahmed = { gender: "male", name: "Ahmed Tahboub", city: "Dubai", region: "GCC", accent: "Levantine (Jordanian) Arabic-accented English" } as const;
const all = ACCENTS.flatMap((a) => [...VOICES[a].male, ...VOICES[a].female]);

describe("pickVoice", () => {
  it("has two different men and two different women for every accent", () => {
    expect(all).toHaveLength(28);
    expect(new Set(all).size).toBe(28);
  });

  it("gives the same person the same voice every time", () => {
    const first = pickVoice(ahmed);
    for (let i = 0; i < 50; i++) expect(pickVoice(ahmed)).toBe(first);
  });

  it("matches the voice to the accent and gender, and uses both voices", () => {
    for (const voiceAccent of ACCENTS)
      for (const gender of ["male", "female"] as const) {
        const got = Array.from({ length: 40 }, (_, i) => pickVoice({ ...ahmed, name: `Person ${i}`, gender, voiceAccent }));
        expect([...new Set(got)].sort()).toEqual([...VOICES[voiceAccent][gender]].sort());
      }
  });
});

describe("accentOf, for people saved without a voice accent", () => {
  it("reads the written accent, then falls back to the region", () => {
    expect(accentOf(ahmed)).toBe("arabic");
    expect(accentOf({ region: "GCC", accent: "Dubai-raised Indian English with a light Gulf lilt and occasional Hindi and Arabic fillers" })).toBe("indian");
    expect(accentOf({ region: "GCC", accent: "Pakistani-accented English (Karachi), mixed with Urdu phrases" })).toBe("pakistani");
    expect(accentOf({ region: "UK", accent: "West Yorkshire (Leeds)" })).toBe("british");
    expect(accentOf({ region: "AU", accent: "broad Queensland" })).toBe("australian");
  });
});

describe("usableVoice", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const reply = (status: number, body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));

  it("uses the accent voice when it is available", async () => {
    reply(200, "{}");
    expect(await usableVoice(ahmed, "k")).toBe(pickVoice(ahmed));
  });

  it("uses a standard voice when ElevenLabs does not have it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    reply(400, '{"detail":{"code":"voice_not_found"}}');
    expect(await usableVoice(ahmed, "k")).toBe(fallbackVoice(ahmed));
  });

  it("keeps the accent voice when the check itself fails", async () => {
    reply(500, "oops");
    expect(await usableVoice(ahmed, "k")).toBe(pickVoice(ahmed));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await usableVoice(ahmed, "k")).toBe(pickVoice(ahmed));
  });
});

describe("accent choice", () => {
  it("mixes backgrounds in the Gulf without leaving any out", () => {
    const rolled = Array.from({ length: 1000 }, (_, i) => rollGulfAccent(() => i / 1000));
    const share = (a: string) => rolled.filter((x) => x === a).length / 1000;
    expect([share("indian"), share("arabic"), share("pakistani"), share("filipino"), share("british")]).toEqual([0.3, 0.25, 0.2, 0.15, 0.1]);
  });

  it("is automatic unless a known accent is chosen", () => {
    const call = { presetId: "p", profile: "Owner of a clinic in Dubai", difficulty: "easy" };
    expect(sessionInput.parse(call).accent).toBe("auto");
    expect(sessionInput.parse({ ...call, accent: "filipino" }).accent).toBe("filipino");
    expect(sessionInput.safeParse({ ...call, accent: "klingon" }).success).toBe(false);
  });
});
