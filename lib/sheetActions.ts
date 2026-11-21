"use server";

import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { cheatSheets, presets, prospectTypes } from "@/db/schema";
import { generateForPreset } from "@/lib/cheatsheet";
import { writeScript, scriptLines } from "@/lib/scriptWriter";
import { uncheckedClaims } from "@/lib/factCheck";
import { answerHash, type Overlay } from "@/lib/answerBank";
import { applyChoices, applyGenerated, buildProposal, emptySheet, GENERATED, normalizeSheet, strayBrackets, type Proposal, type Section } from "@/lib/sheetModel";
import { getAnswerBank, getSheet, projectText } from "@/lib/sheetData";

export type SheetResult = { error?: string; ok?: boolean };

const saveInput = z.array(z.object({ id: z.string(), lines: z.array(z.string().max(500)).max(60) })).max(20);

function write(presetId: string, patch: { sections?: Section[]; base?: Record<string, string[]>; overlay?: Overlay; generated?: boolean }) {
  const now = Date.now();
  const existing = db.select().from(cheatSheets).where(eq(cheatSheets.presetId, presetId)).get();
  const values = {
    ...(patch.sections ? { sections: JSON.stringify(patch.sections) } : {}),
    ...(patch.base ? { base: JSON.stringify(patch.base) } : {}),
    ...(patch.overlay ? { answers: JSON.stringify(patch.overlay) } : {}),
    ...(patch.generated ? { generatedAt: now } : {}),
    updatedAt: now,
  };
  if (existing) db.update(cheatSheets).set(values).where(eq(cheatSheets.presetId, presetId)).run();
  else db.insert(cheatSheets).values({ presetId, sections: JSON.stringify(patch.sections ?? emptySheet()), generatedAt: null, ...values }).run();
}

const refresh = (presetId: string) => {
  revalidatePath(`/cheatsheet/${presetId}`);
  revalidatePath(`/projects/${presetId}`);
};

function presetOf(presetId: string) {
  return db.select().from(presets).where(eq(presets.id, presetId)).get();
}

/** Numbers or promises the project does not back, plus any bracket the AI should not have left. */
function flagger(text: string) {
  return (lines: string[]) => [...new Set([...lines.flatMap((l) => uncheckedClaims(l, text).map((c) => c.text)), ...strayBrackets(lines)])];
}

export type ProposalResult = { error?: string; proposal?: Proposal };

/** Spends Anthropic credit (Opus, about $0.06-0.10). Returns a draft; nothing is saved until the user chooses. */
export async function proposeScript(presetId: string): Promise<ProposalResult> {
  const preset = presetOf(presetId);
  if (!preset) return { error: "Project not found" };
  const sheet = getSheet(presetId);
  try {
    const types = db.select().from(prospectTypes).where(eq(prospectTypes.presetId, presetId)).orderBy(asc(prospectTypes.createdAt)).all();
    const written = await writeScript(preset, { prospectTypes: types, examples: getAnswerBank(presetId, sheet) });
    return { proposal: buildProposal("script", sheet.sections, sheet.base, scriptLines(written), flagger(projectText(preset))) };
  } catch (err) {
    console.error("script writing failed", err);
    return { error: "Could not write the script. Try again." };
  }
}

/** Spends Anthropic credit (Opus, about $0.02): backup questions, objection replies, ask and proof, as a draft. */
export async function proposeBackup(presetId: string): Promise<ProposalResult> {
  const preset = presetOf(presetId);
  if (!preset) return { error: "Project not found" };
  const sheet = getSheet(presetId);
  try {
    const fresh = applyGenerated(sheet.sections, await generateForPreset(preset));
    const proposed = Object.fromEntries(fresh.filter((s) => GENERATED.includes(s.id as never)).map((s) => [s.id, s.lines]));
    return { proposal: buildProposal("backup", sheet.sections, sheet.base, proposed, flagger(projectText(preset))) };
  } catch (err) {
    console.error("cheat sheet generation failed", err);
    return { error: "Could not generate the cheat sheet. Try again." };
  }
}

const proposalInput = z.object({
  kind: z.enum(["script", "backup"]),
  rows: z
    .array(z.object({ id: z.string(), title: z.string(), current: z.array(z.string()), proposed: z.array(z.string().max(500)).max(20), edited: z.boolean(), flags: z.array(z.string()) }))
    .max(20),
});

/** Saves the user's choice per section ("mine" keeps their text). Free. */
export async function applyProposal(presetId: string, proposal: Proposal, choices: Record<string, "mine" | "new">): Promise<SheetResult> {
  const parsed = proposalInput.safeParse(proposal);
  if (!parsed.success) return { error: "That draft is malformed." };
  if (!presetOf(presetId)) return { error: "Project not found" };
  const sheet = getSheet(presetId);
  const out = applyChoices(sheet.sections, sheet.base, parsed.data, choices);
  write(presetId, { sections: out.sections, base: out.base, generated: parsed.data.kind === "backup" || !sheet.generatedAt });
  refresh(presetId);
  return { ok: true };
}

export async function saveSheet(presetId: string, sections: { id: string; lines: string[] }[]): Promise<SheetResult> {
  const parsed = saveInput.safeParse(sections);
  if (!parsed.success) return { error: "That sheet is too long or malformed." };
  if (!presetOf(presetId)) return { error: "Project not found" };
  const cleaned = parsed.data.map((s) => ({ id: s.id, lines: s.lines.map((l) => l.trim()).filter(Boolean) }));
  write(presetId, { sections: normalizeSheet(cleaned) });
  refresh(presetId);
  return { ok: true };
}

/** Adds one better line from a scorecard to the project's "My own lines" section. Free: no AI. */
export async function addLine(presetId: string, text: string): Promise<SheetResult> {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return { error: "Nothing to save." };
  if (line.length > 500) return { error: "That line is too long for the cheat sheet." };
  if (!presetOf(presetId)) return { error: "Project not found" };

  const sections = getSheet(presetId).sections;
  const notes = sections.find((s) => s.id === "notes");
  if (!notes) return { error: "Could not find your notes section." };
  if (notes.lines.includes(line)) return { ok: true };
  if (notes.lines.length >= 60) return { error: "Your own lines section is full. Remove some first." };

  write(presetId, { sections: sections.map((s) => (s.id === "notes" ? { ...s, lines: [...s.lines, line] } : s)) });
  refresh(presetId);
  return { ok: true };
}

// ---- Answer bank: these only change the user's overlay; the bank itself is rebuilt from calls each time. ----

const answerInput = z.object({
  question: z.string().trim().min(2, "Write the question or objection").max(300),
  answer: z.string().trim().max(600),
  triggers: z.array(z.string().trim().max(40)).max(12).optional(),
});

function updateOverlay(presetId: string, change: (o: Overlay) => Overlay): SheetResult {
  if (!presetOf(presetId)) return { error: "Project not found" };
  write(presetId, { overlay: change(structuredClone(getSheet(presetId).overlay)) });
  refresh(presetId);
  return { ok: true };
}

export async function saveAnswer(presetId: string, key: string, entry: { question: string; answer: string; triggers?: string[] }): Promise<SheetResult> {
  const parsed = answerInput.safeParse(entry);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return updateOverlay(presetId, (o) => {
    const mine = o.mine.find((m) => m.key === key);
    if (mine) Object.assign(mine, parsed.data);
    else o.edited[key] = parsed.data;
    if (!o.reviewed.includes(key)) o.reviewed.push(key);
    return o;
  });
}

export async function addAnswer(presetId: string, entry: { question: string; answer: string; triggers?: string[] }): Promise<SheetResult> {
  const parsed = answerInput.safeParse(entry);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return updateOverlay(presetId, (o) => {
    if (o.mine.length >= 100) return o;
    o.mine.push({ key: `mine:${randomUUID().slice(0, 8)}`, ...parsed.data });
    return o;
  });
}

export async function removeAnswer(presetId: string, key: string): Promise<SheetResult> {
  return updateOverlay(presetId, (o) => {
    o.mine = o.mine.filter((m) => m.key !== key);
    if (!o.removed.includes(key)) o.removed.push(key);
    return o;
  });
}

/**
 * "This answer is true, I can say it." Tied to the exact wording: editing it needs a new approval.
 * With `addToFacts`, the answer also joins the project's facts, so the next script rewrite can use it and other
 * answers that say the same thing stop showing "Check this".
 */
export async function approveAnswer(presetId: string, key: string, answer: string, addToFacts = false): Promise<SheetResult> {
  if (addToFacts) {
    const preset = presetOf(presetId);
    if (!preset) return { error: "Project not found" };
    const line = answer.replace(/\s+/g, " ").trim();
    if (line && !preset.facts.includes(line)) {
      const facts = [preset.facts.trim(), line].filter(Boolean).join("\n");
      if (facts.length > 3000) return { error: "Your facts are full (3,000 characters). Shorten them on the project page first." };
      db.update(presets).set({ facts }).where(eq(presets.id, presetId)).run();
    }
  }
  return updateOverlay(presetId, (o) => {
    o.approved[key] = answerHash(answer);
    if (!o.reviewed.includes(key)) o.reviewed.push(key);
    return o;
  });
}

/** "Keep as it is": the user looked at these new answers after a call and is happy. Free. */
export async function markReviewed(presetId: string, keys: string[]): Promise<SheetResult> {
  const clean = keys.filter((k) => typeof k === "string" && k.length < 200).slice(0, 200);
  return updateOverlay(presetId, (o) => {
    for (const k of clean) if (!o.reviewed.includes(k)) o.reviewed.push(k);
    return o;
  });
}
