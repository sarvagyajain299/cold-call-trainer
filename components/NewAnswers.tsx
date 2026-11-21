"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BankEntry } from "@/lib/answerBank";
import { approveAnswer, markReviewed, removeAnswer, saveAnswer } from "@/lib/sheetActions";
import { Badge, EntryForm } from "@/components/AnswerBankEditor";

/**
 * On the scorecard: the answers this call added to the project's answer bank, to keep, fix or delete while the call
 * is fresh. Each one is asked about once; after that it lives on the cheat sheet page. Free: no AI.
 */
export function NewAnswers({ presetId, entries }: { presetId: string; entries: BankEntry[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (entries.length === 0) return null;

  const run = (fn: () => Promise<{ error?: string }>, done?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.error) return setMessage(res.error);
      setMessage(null);
      done?.();
      router.refresh();
    });

  return (
    <section className="flex flex-col gap-3 rounded-lg border-2 border-foreground p-4" aria-labelledby="new-answers">
      <div>
        <h2 id="new-answers" className="text-lg font-semibold">New answers from this call ({entries.length})</h2>
        <p className="text-sm text-zinc-500">
          These go into your answer bank and light up on your next calls. Check them now, while the call is fresh.
        </p>
      </div>
      {message && <p role="alert" className="text-sm text-red-600">{message}</p>}

      <ul className="flex flex-col divide-y">
        {entries.map((e) => (
          <li key={e.key} className="flex flex-col gap-2 py-3 first:pt-0">
            {editing === e.key ? (
              <EntryForm
                initial={{ question: e.question, answer: e.answer, triggers: "" }}
                pending={pending}
                saveLabel="Save answer"
                onCancel={() => setEditing(null)}
                onSave={(v) => run(() => saveAnswer(presetId, e.key, v), () => setEditing(null))}
              />
            ) : (
              <>
                <p className="text-sm"><span className="text-zinc-500">They asked: </span><span className="font-medium">{e.question}</span></p>
                {e.answer ? (
                  <p className="leading-snug">
                    <span className="text-sm text-zinc-500">{e.origin === "yours" ? "Your answer (it worked): " : "Answer to use: "}</span>
                    {e.answer}
                  </p>
                ) : (
                  <p className="text-sm text-zinc-500">No answer yet. Write the one you want to read out next time.</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Badge e={e} />
                  {e.sources.length > 1 && <span className="text-xs text-zinc-500">Asked in {e.sources.length} calls</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.status === "check" || e.status === "conflict" ? (
                    <button
                      onClick={() => run(() => approveAnswer(presetId, e.key, e.answer, true))}
                      disabled={pending}
                      className="rounded-full bg-foreground px-3 py-1 text-sm text-background disabled:opacity-50"
                    >
                      True: approve and add to facts
                    </button>
                  ) : (
                    e.answer && (
                      <button onClick={() => run(() => markReviewed(presetId, [e.key]))} disabled={pending} className="rounded-full bg-foreground px-3 py-1 text-sm text-background disabled:opacity-50">
                        Keep
                      </button>
                    )
                  )}
                  <button onClick={() => setEditing(e.key)} disabled={pending} className="rounded-full border px-3 py-1 text-sm">
                    {e.answer ? "Edit" : "Write answer"}
                  </button>
                  <button onClick={() => run(() => removeAnswer(presetId, e.key))} disabled={pending} className="rounded-full px-3 py-1 text-sm text-zinc-500 underline">
                    Delete
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-3 border-t pt-3 text-sm">
        {entries.some((e) => e.status === "ok") && (
          <button
            onClick={() => run(() => markReviewed(presetId, entries.filter((e) => e.status === "ok").map((e) => e.key)))}
            disabled={pending}
            className="rounded-full border px-3 py-1 disabled:opacity-50"
          >
            Keep all that need no check
          </button>
        )}
        <Link href={`/cheatsheet/${presetId}`} className="underline">See the whole answer bank</Link>
      </div>
    </section>
  );
}
