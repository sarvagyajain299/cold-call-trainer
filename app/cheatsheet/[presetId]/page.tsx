import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { presets } from "@/db/schema";
import { getAnswerBank, getPersonal, getSheet } from "@/lib/sheetData";
import { SCRIPT_ORDER } from "@/lib/sheetModel";
import { SheetEditor } from "@/components/SheetEditor";
import { AnswerBankEditor } from "@/components/AnswerBankEditor";

async function Loaded({ params }: { params: Promise<{ presetId: string }> }) {
  const { presetId } = await params;
  await connection();
  const preset = db.select().from(presets).where(eq(presets.id, presetId)).get();
  if (!preset) notFound();
  const sheet = getSheet(presetId);
  const bank = getAnswerBank(presetId, sheet);

  return (
    <>
      <div>
        <p className="text-sm text-zinc-500">{preset.name} · goal: {preset.callGoal}</p>
        <h1 className="text-2xl font-semibold">Call script and cheat sheet</h1>
        <p className="mt-1 text-sm text-zinc-500 print:hidden">
          This belongs to this project only. Rehearse it before the call. It also sits beside the call screen, and you can hide it there. It never shows anything about who you are about to call.
        </p>
      </div>
      <SheetEditor
        presetId={presetId}
        initial={sheet.sections}
        generatedAt={sheet.generatedAt}
        scriptWritten={SCRIPT_ORDER.some((id) => id in sheet.base)}
        personal={getPersonal(presetId)}
      />
      <AnswerBankEditor presetId={presetId} bank={bank} hasFacts={preset.facts.trim().length > 0} />
    </>
  );
}

export default function CheatSheetPage({ params }: { params: Promise<{ presetId: string }> }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <Link href="/" className="text-sm text-zinc-500 print:hidden">← Home</Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Loaded params={params} />
      </Suspense>
    </main>
  );
}
