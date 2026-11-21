import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { cheatSheets, lessons, presets, sessions, type Preset } from "@/db/schema";
import { normalizeSheet, objectionReplies, type Section } from "@/lib/sheetModel";
import { countHabits, type HabitCount } from "@/lib/progress";
import { buildAnswerBank, normalizeOverlay, type BankEntry, type CallInput, type Overlay } from "@/lib/answerBank";
import type { LessonData } from "@/lib/lessons/model";
import type { StoredReport } from "@/lib/scoring";

export type StoredSheet = {
  sections: Section[];
  generatedAt: number | null;
  exists: boolean;
  /** What the AI last wrote per section; a section that differs was edited by the user. */
  base: Record<string, string[]>;
  overlay: Overlay;
};

function parse(text: string | null | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function getSheet(presetId: string): StoredSheet {
  const row = db.select().from(cheatSheets).where(eq(cheatSheets.presetId, presetId)).get();
  if (!row) return { sections: normalizeSheet(null), generatedAt: null, exists: false, base: {}, overlay: normalizeOverlay(null) };
  const base = parse(row.base);
  return {
    sections: normalizeSheet(parse(row.sections)),
    generatedAt: row.generatedAt,
    exists: true,
    base: base && typeof base === "object" ? (base as Record<string, string[]>) : {},
    overlay: normalizeOverlay(parse(row.answers)),
  };
}

/** The only things the user has said are true: the offer, the price and the facts. */
export const projectText = (p: Preset) => [p.offer, p.price, p.facts].filter(Boolean).join("\n");

function scoredCalls(presetId: string): { session: typeof sessions.$inferSelect; report: StoredReport }[] {
  return db
    .select()
    .from(sessions)
    .where(and(eq(sessions.presetId, presetId), isNotNull(sessions.report)))
    .all()
    .flatMap((s) => {
      const report = parse(s.report) as StoredReport | null;
      return report?.analysis ? [{ session: s, report }] : [];
    });
}

/** The answer bank for one project, built fresh from its scored calls and lessons. Free: no AI. */
export function getAnswerBank(presetId: string, sheet: StoredSheet = getSheet(presetId)): BankEntry[] {
  const preset = db.select().from(presets).where(eq(presets.id, presetId)).get();
  if (!preset) return [];
  const calls = scoredCalls(presetId);
  const calInputs: CallInput[] = calls.map(({ session, report }) => ({
    sessionId: session.id,
    createdAt: session.createdAt,
    personaName: report.persona?.name ?? "",
    businessName: report.persona?.businessName,
    analysis: {
      objections: report.analysis.objections ?? [],
      missedSignals: report.analysis.missedSignals ?? [],
      moments: report.analysis.moments ?? [],
    },
    transcript: report.transcript ?? [],
  }));
  const ids = calls.map((c) => c.session.id);
  const lessonRows = ids.length ? db.select().from(lessons).where(inArray(lessons.sessionId, ids)).all() : [];
  const lessonInputs = lessonRows.flatMap((l) => {
    const data = parse(l.data) as LessonData | null;
    return data?.practice ? [{ sessionId: l.sessionId, prospectQuestion: data.practice.prospectQuestion, modelLine: data.practice.modelLine }] : [];
  });
  return buildAnswerBank({
    calls: calInputs,
    lessons: lessonInputs,
    sheetObjections: objectionReplies(sheet.sections),
    overlay: sheet.overlay,
    projectText: projectText(preset),
  });
}

export type Personal = {
  focus: string | null;
  habits: HabitCount[];
};

/**
 * From the user's own scorecards: the last focus in THIS project and their top habits across all calls.
 * Names are masked, so it never reveals who a "Call again" will reach.
 */
export function getPersonal(presetId: string): Personal {
  const reports = db
    .select()
    .from(sessions)
    .where(isNotNull(sessions.report))
    .all()
    .map((s) => ({ presetId: s.presetId, report: parse(s.report) as StoredReport | null }))
    .filter((r): r is { presetId: string; report: StoredReport } => !!r.report?.analysis)
    .sort((a, b) => b.report.createdAt - a.report.createdAt);
  const mine = reports.find((r) => r.presetId === presetId);
  let focus = mine?.report.analysis.focusNextCall ?? null;
  if (focus && mine) {
    const names = [mine.report.persona.name, ...mine.report.persona.name.split(" ")].filter((n) => n.length > 1);
    for (const n of names) focus = focus.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}('s)?\\b`, "g"), "the prospect$1");
  }
  return { focus, habits: countHabits(reports.map((r) => r.report), 10).slice(0, 3) };
}
