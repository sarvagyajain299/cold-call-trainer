"use server";

import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ACCENT_LABELS } from "@/lib/accents";
import { db } from "@/lib/db";
import { presets, sessions } from "@/db/schema";
import { personEditInput, presetInput, sessionInput } from "@/lib/validation";
import { personaKey } from "@/lib/people";
import { notePersonReused } from "@/lib/costStore";

export type FormState = { error?: string } | undefined;

export async function createPreset(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = presetInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  db.insert(presets)
    .values({ id: randomUUID(), createdAt: Date.now(), ...parsed.data })
    .run();
  revalidatePath("/");
  redirect("/");
}

/** Saves changes to a project. Calls made from now on use them; existing scorecards are not re-scored. */
export async function updatePreset(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = presetInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const result = db.update(presets).set(parsed.data).where(eq(presets.id, id)).run();
  if (result.changes === 0) return { error: "That project no longer exists" };
  refreshLists();
  redirect("/");
}

// Starts a fresh call against the same prospect: same person, mood and situation, so you can try again.
// The persona is copied, so no new one is generated and nothing is spent on Anthropic.
export async function redoCall(sourceId: string) {
  const source = db.select().from(sessions).where(eq(sessions.id, sourceId)).get();
  if (!source?.persona) throw new Error("That call has no prospect to reuse");

  const id = randomUUID();
  db.insert(sessions)
    .values({
      id,
      presetId: source.presetId,
      profile: source.profile,
      difficulty: source.difficulty,
      persona: source.persona,
      createdAt: Date.now(),
    })
    .run();
  notePersonReused(id);
  revalidatePath("/calls");
  redirect(`/call/${id}`);
}

export async function createSession(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = sessionInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { accent, ...call } = parsed.data;
  // A chosen accent is part of what you know about the person, so it goes in the profile.
  if (accent !== "auto") call.profile += `\nAccent: ${ACCENT_LABELS[accent]}`;

  const id = randomUUID();
  db.insert(sessions).values({ id, createdAt: Date.now(), ...call }).run();
  redirect(`/call/${id}`);
}

// Deletes the files a call left on disk. The id is a UUID from our database, so the path stays in the folder.
async function removeRecordings(id: string) {
  const dir = path.join(process.cwd(), "recordings");
  await Promise.all(
    [`${id}.webm`, `${id}.voice.json`].map((f) => rm(path.join(dir, f), { force: true })),
  );
}

function refreshLists() {
  revalidatePath("/");
  revalidatePath("/calls");
  revalidatePath("/people");
}

/** Deletes one call: its scorecard, transcript and recording. Cannot be undone. */
export async function deleteCall(id: string) {
  const row = db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id)).get();
  if (!row) return;
  db.delete(sessions).where(eq(sessions.id, row.id)).run();
  await removeRecordings(row.id);
  refreshLists();
}

/** Deletes a project and every call made under it. Cannot be undone. */
export async function deleteProject(id: string) {
  const project = db.select({ id: presets.id }).from(presets).where(eq(presets.id, id)).get();
  if (!project) return;
  const calls = db.select({ id: sessions.id }).from(sessions).where(eq(sessions.presetId, project.id)).all();
  db.transaction((tx) => {
    tx.delete(sessions).where(eq(sessions.presetId, project.id)).run();
    tx.delete(presets).where(eq(presets.id, project.id)).run();
  });
  await Promise.all(calls.map((c) => removeRecordings(c.id)));
  refreshLists();
}

/** All calls with one person (they share the same saved prospect). */
function callsWithPerson(key: string) {
  return db
    .select({ id: sessions.id, persona: sessions.persona })
    .from(sessions)
    .all()
    .filter((r) => r.persona && personaKey(r.persona) === key);
}

/** Deletes a person and every call with them. Cannot be undone. */
export async function deletePerson(key: string) {
  const calls = callsWithPerson(key);
  if (calls.length === 0) return;
  db.transaction((tx) => {
    for (const c of calls) tx.delete(sessions).where(eq(sessions.id, c.id)).run();
  });
  await Promise.all(calls.map((c) => removeRecordings(c.id)));
  refreshLists();
}

/**
 * Renames or re-describes a person on every call with them, so future calls use the new details.
 * Scorecards you already have keep the details they were written with.
 */
export async function updatePerson(key: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = personEditInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const calls = callsWithPerson(key);
  if (calls.length === 0) return { error: "That person no longer exists" };

  const updated = JSON.stringify({ ...JSON.parse(calls[0].persona as string), ...parsed.data });
  db.transaction((tx) => {
    for (const c of calls) tx.update(sessions).set({ persona: updated }).where(eq(sessions.id, c.id)).run();
  });
  refreshLists();
  redirect(`/people/${personaKey(updated)}`);
}
