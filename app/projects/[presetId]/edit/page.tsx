import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { presets } from "@/db/schema";
import { PresetForm } from "@/components/PresetForm";

async function Loaded({ params }: { params: Promise<{ presetId: string }> }) {
  const { presetId } = await params;
  await connection();
  const preset = db.select().from(presets).where(eq(presets.id, presetId)).get();
  if (!preset) notFound();
  return (
    <>
      <Link href={`/projects/${preset.id}`} className="text-sm text-zinc-500">← {preset.name}</Link>
      <h1 className="text-2xl font-semibold">Edit project</h1>
      <PresetForm preset={preset} />
    </>
  );
}

export default function EditPreset({ params }: { params: Promise<{ presetId: string }> }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Loaded params={params} />
      </Suspense>
    </main>
  );
}
