import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { sessions } from "@/db/schema";
import { groupPeople } from "@/lib/people";
import { PersonForm } from "@/components/PersonForm";

async function Loaded({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  await connection();
  const person = groupPeople(db.select().from(sessions).all()).people.find((p) => p.key === key);
  if (!person) notFound();
  const { name, role, businessName, city, country } = person.persona;
  return (
    <>
      <Link href={`/people/${key}`} className="text-sm text-zinc-500">← Back to {name}</Link>
      <h1 className="text-2xl font-semibold">Edit person</h1>
      <p className="-mt-4 text-sm text-zinc-500">
        Future calls use these details. Their mood, situation and objections stay the same. Scorecards you already have keep the old details.
      </p>
      <PersonForm personKey={key} person={{ name, role, businessName, city, country }} />
    </>
  );
}

export default function EditPerson({ params }: { params: Promise<{ key: string }> }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Loaded params={params} />
      </Suspense>
    </main>
  );
}
