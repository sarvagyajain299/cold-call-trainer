import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { sessions } from "@/db/schema";
import { groupPeople, type Waiting } from "@/lib/people";
import { deletePerson, redoCall } from "@/lib/actions";
import ItemMenu from "@/components/ItemMenu";
import { Trend } from "@/components/Trend";
import { ratingColour, shortDate as when } from "@/lib/format";

function WaitingItem({ w }: { w: Waiting }) {
  const action =
    w.state === "ready" ? (
      <Link
        href={`/call/${w.sessionId}`}
        className="shrink-0 whitespace-nowrap rounded-full bg-foreground px-4 py-1.5 text-sm text-background"
      >
        Start this call
      </Link>
    ) : w.state === "needs_scoring" ? (
      <Link
        href={`/report/${w.sessionId}`}
        className="shrink-0 whitespace-nowrap rounded-full border px-4 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-900"
      >
        Get the scorecard
      </Link>
    ) : (
      <form action={redoCall.bind(null, w.sessionId)} className="shrink-0">
        <button className="shrink-0 whitespace-nowrap rounded-full border px-4 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-900">
          Retry with the same person
        </button>
      </form>
    );
  return (
    <li className="flex items-center justify-between gap-4 rounded-lg border p-4 text-sm">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-1">{w.profile}</p>
        <p className="text-xs text-zinc-500">
          {when.format(w.createdAt)} · {w.difficulty} ·{" "}
          {w.state === "ready"
            ? "not called yet"
            : w.state === "needs_scoring"
              ? "called, not scored"
              : "the call never connected"}
        </p>
      </div>
      {action}
    </li>
  );
}

async function Everyone() {
  await connection();
  const rows = db.select().from(sessions).all();
  const { people, waiting } = groupPeople(rows);

  return (
    <>
      <section className="flex flex-col gap-3">
        {people.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-sm text-zinc-500">
            Nobody yet. Start a call from a project and the person you are
            calling appears here.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {people.map((p) => {
              const scored = [...p.calls].reverse().filter((c) => c.scored);
              const latest = scored[scored.length - 1];
              // Calls set up but never dialled do not count as calls.
              const dialled = p.calls.filter((c) => c.status !== "setup");
              return (
                <li
                  key={p.key}
                  className="rounded-lg border pr-2 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                >
                  <ItemMenu
                    label={`person ${p.persona.name}`}
                    editHref={`/people/${p.key}/edit`}
                    editLabel="Edit person"
                    remove={{
                      what: "this person",
                      name: `${p.persona.name}, ${p.persona.role}`,
                      details: [
                        dialled.length === 0
                          ? "The call set up for them (not dialled yet)."
                          : `${dialled.length === 1 ? "Their 1 call" : `All ${dialled.length} calls`} with them, with scorecards and recordings.`,
                      ],
                      confirmWord: "delete",
                      onConfirm: deletePerson.bind(null, p.key),
                    }}
                  >
                    <Link
                      href={`/people/${p.key}`}
                      className="flex items-center justify-between gap-4 p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{p.persona.name}</p>
                        <p className="line-clamp-1 text-sm text-zinc-500">
                          {p.persona.role}, {p.persona.businessName} ·{" "}
                          {p.persona.city}
                        </p>
                        {dialled.length > 0 && (
                          <p className="mt-1 text-xs text-zinc-500">
                            {dialled.length}{" "}
                            {dialled.length === 1 ? "call" : "calls"} · last{" "}
                            {when.format(dialled[0].createdAt)}
                          </p>
                        )}
                      </div>
                      {latest ? (
                        <div className="flex shrink-0 items-center gap-4">
                          <Trend ratings={scored.map((c) => c.rating ?? 0)} />
                          <div className="text-right">
                            <p
                              className={`text-2xl font-semibold tabular-nums ${ratingColour(latest.rating ?? 0)}`}
                            >
                              {latest.rating}
                            </p>
                            <p className="text-xs text-zinc-500">latest /10</p>
                          </div>
                        </div>
                      ) : (
                        <p className="shrink-0 text-xs text-zinc-500">
                          {p.calls.some((c) => c.status !== "setup")
                            ? "not scored yet"
                            : "not called yet"}
                        </p>
                      )}
                    </Link>
                  </ItemMenu>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {waiting.length > 0 && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-lg font-medium">Being set up</h2>
            <p className="text-sm text-zinc-500">
              The person for these calls has not been created yet. Open the call
              and they will be.
            </p>
          </div>
          <ul className="flex flex-col gap-2">
            {waiting.map((w) => (
              <WaitingItem key={w.sessionId} w={w} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function PeoplePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <div className="flex flex-col gap-2">
        <Link href="/" className="text-sm text-zinc-500">
          ← Home
        </Link>
        <h1 className="text-2xl font-semibold">People</h1>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Everyone />
      </Suspense>
    </main>
  );
}
