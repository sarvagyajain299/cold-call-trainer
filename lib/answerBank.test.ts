import { describe, expect, it } from "vitest";
import fixture from "@/lib/fixtures/homeServices.json";
import { answerHash, buildAnswerBank, emptyOverlay, liveEntries, newFromCall, normalizeOverlay, type BankInput, type CallInput, type Overlay } from "@/lib/answerBank";
import { uncheckedClaims } from "@/lib/factCheck";
import { matchAnswer, looksLikeQuestion, nextScriptStep } from "@/lib/liveMatch";
import { keywords, questionPart } from "@/lib/textMatch";

const projectText = `${fixture.preset.offer}\n${fixture.preset.price}`;
const calls = fixture.calls as unknown as CallInput[];
const rajesh = calls[0]; // session 59081054…, the first Rajesh call

const input = (overlay: Overlay = emptyOverlay(), extra: Partial<BankInput> = {}): BankInput => ({
  calls,
  lessons: fixture.lessons,
  sheetObjections: [],
  overlay,
  projectText,
  ...extra,
});
const find = (bank: ReturnType<typeof buildAnswerBank>, words: string) => bank.find((e) => e.question.toLowerCase().includes(words));

describe("answer bank from real calls", () => {
  const bank = buildAnswerBank(input());

  it("includes the small-change, renewal and who-will-update questions", () => {
    const small = find(bank, "small change");
    expect(small?.answer).toContain("Small changes like a phone number are free");
    expect(find(bank, "renewal")).toBeDefined();
    expect(find(bank, "who will update it")).toBeDefined();
  });

  it("merges the same question from two calls", () => {
    const update = find(bank, "who will update it")!;
    expect(update.sources.map((s) => s.sessionId).sort()).toEqual([calls[0].sessionId, calls[1].sessionId].sort());
    expect(update.origin).toBe("lesson");
  });

  it("keeps the newest answer and flags answers that disagree", () => {
    const renewal = find(bank, "how much is the renewal")!;
    expect(renewal.sources).toHaveLength(2);
    expect(renewal.answer).toContain("100"); // the newer call
    expect(renewal.status).toBe("conflict"); // the older call said 60
  });

  it("marks invented promises as 'check'", () => {
    const small = find(bank, "small change")!;
    expect(small.status).toBe("check");
    expect(small.claims.some((c) => c.text.includes("free"))).toBe(true);
  });

  it("never shows the prospect's name or business", () => {
    for (const e of bank) {
      expect(`${e.question} ${e.answer}`).not.toMatch(/Rajesh|Spotless/);
    }
  });

  it("does not add small talk as 'no answer yet'", () => {
    const noAnswer = bank.filter((e) => e.status === "no_answer");
    expect(noAnswer.every((e) => keywords(e.question).some((k) => ["#cost", "#renew", "#contract", "#trust", "#process", "#update"].includes(k)))).toBe(true);
    expect(noAnswer.some((e) => /who (is|are) (this|you)|calling/i.test(e.question))).toBe(false);
  });

  it("adds a 'no answer yet' entry for a serious question nobody answered", () => {
    const one = buildAnswerBank(input(emptyOverlay(), { calls: [rajesh], lessons: [] }));
    expect(one.some((e) => e.status === "no_answer" && /nothing to pay/.test(e.question))).toBe(true);
  });
});

describe("the user's own edits", () => {
  const base = buildAnswerBank(input());
  const small = find(base, "small change")!;

  it("approving an answer clears 'check'; editing it needs a new approval", () => {
    const approved = { ...emptyOverlay(), approved: { [small.key]: answerHash(small.answer) } };
    expect(find(buildAnswerBank(input(approved)), "small change")!.status).toBe("ok");

    const edited = { ...approved, edited: { [small.key]: { question: small.question, answer: "Small changes are free for 2 years." } } };
    const after = find(buildAnswerBank(input(edited)), "small change")!;
    expect(after.edited).toBe(true);
    expect(after.status).toBe("check");
  });

  it("removed entries stay removed when the bank is rebuilt", () => {
    const removed = { ...emptyOverlay(), removed: [small.key] };
    expect(find(buildAnswerBank(input(removed)), "small change")).toBeUndefined();
  });

  it("keeps the same key when a newer call adds the question again", () => {
    const onlyFirst = buildAnswerBank(input(emptyOverlay(), { calls: [rajesh] }));
    const both = buildAnswerBank(input());
    expect(find(onlyFirst, "who will update it")!.key).toBe(find(both, "who will update it")!.key);
  });

  it("adds my own entries and keeps generic sheet replies that calls do not cover", () => {
    const mine = { ...emptyOverlay(), mine: [{ key: "mine:1", question: "Do you work weekends?", answer: "Yes, Saturdays too." }] };
    const bank = buildAnswerBank(input(mine, { sheetObjections: [{ they: "We're not interested", you: "Fair enough. Can I ask what you use today?" }] }));
    expect(find(bank, "weekends")?.origin).toBe("mine");
    expect(find(bank, "not interested")?.origin).toBe("sheet");
  });

  it("reads broken overlay data safely", () => {
    expect(normalizeOverlay(null)).toEqual(emptyOverlay());
    expect(normalizeOverlay({ removed: [1, "a"], approved: { a: 3, b: "x" } })).toEqual({ ...emptyOverlay(), removed: ["a"], approved: { b: "x" } });
  });
});

describe("fact check", () => {
  it("passes facts that are in the project, flags ones that are not", () => {
    expect(uncheckedClaims("It's 1,000 AED one-time, including domain and hosting for year 1.", projectText)).toEqual([]);
    expect(uncheckedClaims("From year two it's 60 dirhams a year.", projectText).map((c) => c.text)).toContain("60");
  });

  it("does not let 'free preview' vouch for 'free changes'", () => {
    expect(uncheckedClaims("The preview is free.", projectText)).toEqual([]);
    expect(uncheckedClaims("Small changes are free.", projectText).map((c) => c.kind)).toContain("promise");
  });

  it("ignores call-back times", () => {
    expect(uncheckedClaims("Can I call you at 11am?", "")).toEqual([]);
  });
});

describe("live match", () => {
  const live = liveEntries(buildAnswerBank(input()));

  it("finds the right answer for Rajesh's real lines", () => {
    const lines: [string, string][] = [
      ["Hmm, okay, no retainer, that is fine. But what is the charge for one small change, like adding a service or a phone number? Anyway, you send the preview on WhatsApp, I will look when I am free.", "small change"],
      ["And that one thousand, is it one time only, or after one year you will ask me again for renewal?", "renewal"],
      ["Okay, sixty dirhams a year, that I can understand, thank you. Now another thing, who will update it? I don't have time for computer work.", "who will update it"],
    ];
    for (const [line, want] of lines) expect(matchAnswer(line, live)?.entry.question.toLowerCase()).toContain(want);
  });

  it("matches new wording of the same question", () => {
    expect(matchAnswer("How much do you charge if I want to change my phone number later?", live)?.entry.question).toMatch(/small change/);
    expect(matchAnswer("And who keeps it updated after?", live)?.entry.question).toMatch(/update/);
  });

  it("returns nothing for unrelated lines", () => {
    expect(matchAnswer("Hello, yes, tell me?", live)).toBeNull();
    expect(matchAnswer("The weather is very hot in Dubai today.", live)).toBeNull();
    expect(matchAnswer("", live)).toBeNull();
  });

  it("knows a question or brush-off when it sees one", () => {
    expect(looksLikeQuestion("What is the cost")).toBe(true);
    expect(looksLikeQuestion("We already have someone for that.")).toBe(true);
    expect(looksLikeQuestion("Okay, good.")).toBe(false);
  });

  it("moves through the script from my own words, forward only", () => {
    const steps = [["Hi [Name], this is Sam from Acme."], ["I'm calling because pest control companies lose bookings without a website."], ["How do customers find you today?"]];
    expect(nextScriptStep("Hi there, this is Sam from Acme", steps, 0)).toBe(1);
    expect(nextScriptStep("pest control companies lose bookings", steps, 1)).toBe(2);
    expect(nextScriptStep("Hi this is Sam from Acme", steps, 2)).toBe(2);
    expect(nextScriptStep("yes", steps, 1)).toBe(1);
  });

  it("keeps a short question with the sentence before it", () => {
    expect(questionPart("No payment before I see it. Is that fine?")).toBe("No payment before I see it. Is that fine?");
  });
});

describe("keys", () => {
  it("are unique, so React and the overlay never mix two entries up", () => {
    const bank = buildAnswerBank(input());
    expect(new Set(bank.map((e) => e.key)).size).toBe(bank.length);
  });
});

describe("fact check: call length", () => {
  it("does not flag the length of the call", () => {
    expect(uncheckedClaims("Can I take 30 seconds? It takes two minutes.", "")).toEqual([]);
    expect(uncheckedClaims("Ready in 5 days.", "")).not.toEqual([]);
  });
});

describe("your own good answers", () => {
  it("keeps your words when the coach scored the reply 7 or more", () => {
    const call: CallInput = {
      sessionId: "s-good",
      createdAt: 5,
      personaName: "Maria Lopez",
      analysis: {
        objections: [{ timeSecs: 20, quote: "Do you work with small clinics like mine?", score: 8, betterResponse: "" }],
        missedSignals: [],
        moments: [],
      },
      transcript: [
        { role: "prospect", text: "Do you work with small clinics like mine?", t: 20 },
        { role: "trainee", text: "Um, yes. Most of my clients are small clinics, Maria. That is who I build for.", t: 24 },
      ],
    };
    const bank = buildAnswerBank({ calls: [call], lessons: [], sheetObjections: [], overlay: emptyOverlay(), projectText: "" });
    const e = bank.find((x) => x.question.includes("small clinics"))!;
    expect(e.origin).toBe("yours");
    expect(e.answer).toBe("yes. Most of my clients are small clinics, [Name]. That is who I build for.");
  });

  it("treats include, included and including as the same promise", () => {
    expect(uncheckedClaims("Updates are included.", "Price including updates in year 1.")).toEqual([]);
  });
});

describe("edits survive a key change", () => {
  it("re-attaches an edit to the same question by its wording", () => {
    const bank = buildAnswerBank(input());
    const cost = find(bank, "what is the cost")!;
    const overlay = { ...emptyOverlay(), edited: { "old-key-that-no-longer-exists": { question: cost.question, answer: "2,000 dirhams one time." } } };
    expect(find(buildAnswerBank(input(overlay)), "what is the cost")!.answer).toBe("2,000 dirhams one time.");
  });
});

describe("new answers after a call", () => {
  it("lists what this call added until the user has looked at it", () => {
    const bank = buildAnswerBank(input());
    const fresh = newFromCall(bank, rajesh.sessionId, emptyOverlay());
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((e) => e.sources.some((s) => s.sessionId === rajesh.sessionId))).toBe(true);
    const after = newFromCall(bank, rajesh.sessionId, { ...emptyOverlay(), reviewed: fresh.map((e) => e.key) });
    expect(after).toEqual([]);
  });
});
