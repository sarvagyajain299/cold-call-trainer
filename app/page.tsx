import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { count, desc, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { presets, sessions } from "@/db/schema";
import type { StoredReport } from "@/lib/scoring";
import { deleteCall, deleteProject } from "@/lib/actions";
import ItemMenu from "@/components/ItemMenu";
import { costsByCall } from "@/lib/costStore";
import { totalLabel } from "@/lib/costs";
import { CostRefresh } from "@/components/CostRefresh";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

async function Projects() {
  await connection();
  const all = db.select().from(presets).orderBy(desc(presets.createdAt)).all();
  const callCounts = new Map(
    db.select({ presetId: sessions.presetId, n: count() }).from(sessions).groupBy(sessions.presetId).all().map((r) => [r.presetId, r.n]),
  );

  if (all.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-sm text-zinc-500">
        No projects yet. Create one so the coach knows what you are selling.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {all.map((p) => (
        <li key={p.id} className="rounded-lg border py-4 pl-4 pr-2">
          <ItemMenu
            label={`project ${p.name}`}
            editHref={`/presets/${p.id}/edit`}
            remove={{
              what: "this project",
              name: p.name,
              details: [
                "The project and what you saved about your offer.",
                `${plural(callCounts.get(p.id) ?? 0, "call")} made under it, with their scorecards and recordings.`,
              ],
              confirmWord: "delete",
              onConfirm: deleteProject.bind(null, p.id),
            }}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.name}</p>
                <p className="line-clamp-1 text-sm text-zinc-500">{p.offer}</p>
              </div>
              <Link
                href={`/session/new?preset=${p.id}`}
                className="shrink-0 whitespace-nowrap rounded-full bg-foreground px-4 py-1.5 text-sm text-background"
              >
                Start a call
              </Link>
            </div>
          </ItemMenu>
        </li>
      ))}
    </ul>
  );
}

async function RecentCalls() {
  await connection();
  // Only calls you actually dialled; set-up calls wait on the People page.
  const recent = db.select().from(sessions).where(ne(sessions.status, "setup")).orderBy(desc(sessions.createdAt)).limit(10).all();

  if (recent.length === 0) return <NoCallsYet />;
  const costs = costsByCall(recent);
  return (
    <ul className="flex flex-col gap-2">
      {[...costs.values()].some((c) => c.pending) && <CostRefresh />}
      {recent.map((s) => {
        const rating = s.report ? (JSON.parse(s.report) as StoredReport).analysis.overallRating : null;
        const href = s.status === "setup" || s.status === "live" ? `/call/${s.id}` : `/report/${s.id}`;
        const label = s.status === "done" ? `scored ${rating}/10` : s.status === "scoring" ? "ready to score" : s.status === "setup" ? "not called yet" : s.status;
        return (
          <li key={s.id} className="rounded-lg border pr-2 hover:bg-zinc-50 dark:hover:bg-zinc-900">
            <ItemMenu
              label={`call ${s.profile}`}
              remove={{ what: "this call", name: s.profile, details: ["The call, its transcript and scorecard.", "Your recording of the call."], onConfirm: deleteCall.bind(null, s.id) }}
            >
              <Link href={href} className="flex items-center justify-between gap-3 p-3 text-sm">
                <span className="line-clamp-1">{s.profile}</span>
                <span className="shrink-0 text-right text-zinc-500">
                  {s.difficulty} · {label}
                  <span className="block text-xs">{totalLabel(costs.get(s.id)!.total)}</span>
                </span>
              </Link>
            </ItemMenu>
          </li>
        );
      })}
    </ul>
  );
}

function NoCallsYet() {
  return (
    <p className="text-sm text-zinc-500">
      No calls yet. People you have set up but not called are on the{" "}
      <Link href="/people" className="underline">People</Link> page.
    </p>
  );
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-10">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Cold Call Trainer</h1>
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">
          Save what you sell once. Paste a prospect. Pick up the phone.
        </p>
        <nav className="mt-4 flex gap-2 text-sm">
          <Link href="/people" className="rounded-full border px-4 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-900">People</Link>
          <Link href="/calls" className="rounded-full border px-4 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-900">All calls</Link>
        </nav>
      </header>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">Your projects</h2>
          <Link href="/presets/new" className="rounded-full border px-4 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-900">
            New project
          </Link>
        </div>
        <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
          <Projects />
        </Suspense>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">Recent calls</h2>
          <Link href="/calls" className="text-sm underline">See all calls and scorecards</Link>
        </div>
        <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
          <RecentCalls />
        </Suspense>
      </section>
    </main>
  );
}
