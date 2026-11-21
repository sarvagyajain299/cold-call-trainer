import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { presets, sessions } from "@/db/schema";
import { CallScreen } from "@/components/CallScreen";
import { getAnswerBank, getPersonal, getSheet } from "@/lib/sheetData";
import { liveEntries } from "@/lib/answerBank";

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  const session = db.select().from(sessions).where(eq(sessions.id, id)).get();
  if (!session) notFound();
  const preset = db.select().from(presets).where(eq(presets.id, session.presetId)).get();
  if (!preset) notFound();

  const sheet = getSheet(preset.id);
  let cueCard: { label: string; line: string } | null = null;
  try {
    cueCard = session.cueCard ? (JSON.parse(session.cueCard) as { label: string; line: string }) : null;
  } catch {
    cueCard = null;
  }
  return (
    <CallScreen
      sessionId={session.id}
      presetName={preset.name}
      callGoal={preset.callGoal}
      profile={session.profile}
      sheet={{
        presetId: preset.id,
        sections: sheet.sections,
        generated: sheet.generatedAt !== null,
        personal: getPersonal(preset.id),
        bank: liveEntries(getAnswerBank(preset.id, sheet)),
        me: { callerName: preset.callerName, company: preset.company },
        cueCard,
      }}
    />
  );
}

export default function CallPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-10 text-sm text-zinc-500">Loading…</p>}>
      <Loaded params={params} />
    </Suspense>
  );
}
