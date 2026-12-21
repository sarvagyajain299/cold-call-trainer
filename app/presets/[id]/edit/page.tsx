import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { presets } from "@/db/schema";
import { PresetForm } from "@/components/PresetForm";

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  const preset = db.select().from(presets).where(eq(presets.id, id)).get();
  if (!preset) notFound();
  return <PresetForm preset={preset} />;
}

export default function EditPreset({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-10">
      <Link href="/" className="text-sm text-zinc-500">← Back</Link>
      <h1 className="text-2xl font-semibold">Edit project</h1>
      <p className="-mt-4 text-sm text-zinc-500">Changes apply to calls you make from now on. Scorecards you already have are not re-scored.</p>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Loaded params={params} />
      </Suspense>
    </main>
  );
}
