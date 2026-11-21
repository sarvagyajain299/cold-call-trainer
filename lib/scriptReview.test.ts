import { describe, expect, it } from "vitest";
import { applyChoices, buildProposal, defaultChoices, emptySheet, fillScript, isEdited, scriptBlanks, spokenBusiness, strayBrackets } from "@/lib/sheetModel";

describe("script fill", () => {
  it("fills [Name] and [Business] from the lead card, and keeps brackets until it loads", () => {
    const line = "Hi [Name], I called [Business] because...";
    expect(fillScript(line, { name: "Rajesh Nair", businessName: "Spotless Shield Pest Control Services LLC" })).toBe("Hi Rajesh, I called Spotless Shield Pest Control because...");
    expect(fillScript(line, null)).toBe(line);
  });

  it("drops legal suffixes from business names", () => {
    expect(spokenBusiness("Al Noor Movers L.L.C.")).toBe("Al Noor Movers");
    expect(spokenBusiness("Acme")).toBe("Acme");
  });

  it("allows only [Name] and [Business]", () => {
    expect(strayBrackets(["Hi [Name] from [Business]", "We cost [price]"])).toEqual(["[price]"]);
    expect(scriptBlanks(emptySheet().map((s) => (s.id === "script_opener" ? { ...s, lines: ["Hi [Name], [Business]"] } : s)))).not.toContain("Name");
  });
});

describe("rewrite never wipes edits", () => {
  const sheet = emptySheet().map((s) =>
    s.id === "script_opener" ? { ...s, lines: ["Hi [Name], Sam here, my own words."] } : s.id === "script_reason" ? { ...s, lines: ["AI reason v1"] } : s,
  );
  const base = { script_opener: ["Hi [Name], AI opener v1."], script_reason: ["AI reason v1"] };
  const proposed = { script_opener: ["Hi [Name], AI opener v2."], script_reason: ["AI reason v2"], script_question: ["How do customers find you today?"] };

  it("knows which steps the user changed", () => {
    expect(isEdited("script_opener", sheet[0].lines, base)).toBe(true);
    expect(isEdited("script_reason", ["AI reason v1"], base)).toBe(false);
    // The untouched template counts as not edited.
    expect(isEdited("script_question", emptySheet().find((s) => s.id === "script_question")!.lines, {})).toBe(false);
  });

  it("keeps mine by default where I edited, takes new elsewhere, and records the AI text as the new base", () => {
    const p = buildProposal("script", sheet, base, proposed, (l) => (l.join(" ").includes("v2") ? ["v2"] : []));
    const choices = defaultChoices(p);
    expect(choices).toEqual({ script_opener: "mine", script_reason: "new", script_question: "new" });
    expect(p.rows.find((r) => r.id === "script_reason")!.flags).toEqual(["v2"]);

    const out = applyChoices(sheet, base, p, choices);
    const lines = (id: string) => out.sections.find((s) => s.id === id)!.lines;
    expect(lines("script_opener")).toEqual(["Hi [Name], Sam here, my own words."]);
    expect(lines("script_reason")).toEqual(["AI reason v2"]);
    expect(lines("script_question")).toEqual(["How do customers find you today?"]);
    expect(out.base.script_opener).toEqual(["Hi [Name], AI opener v2."]);
  });

  it("can take the new text over my edit when I choose it", () => {
    const p = buildProposal("script", sheet, base, proposed);
    const out = applyChoices(sheet, base, p, { ...defaultChoices(p), script_opener: "new" });
    expect(out.sections.find((s) => s.id === "script_opener")!.lines).toEqual(["Hi [Name], AI opener v2."]);
  });
});

describe("caller details", () => {
  it("fills [You] and [Company] from the project, even before the lead card loads", () => {
    const me = { callerName: "Frankie", company: "Focus" };
    expect(fillScript("Hi [Name], this is [You] from [Company].", null, me)).toBe("Hi [Name], this is Frankie from Focus.");
    expect(fillScript("Hi [Name], this is [You] from [Company].", { name: "Rajesh Nair" }, me)).toBe("Hi Rajesh, this is Frankie from Focus.");
  });

  it("does not list [You] or [Company] as blanks once the project has them", () => {
    const sheet = emptySheet();
    expect(scriptBlanks(sheet)).toContain("You");
    expect(scriptBlanks(sheet, { callerName: "Frankie", company: "Focus" })).not.toContain("You");
    expect(scriptBlanks(sheet, { callerName: "Frankie", company: "Focus" })).not.toContain("Company");
  });
});
