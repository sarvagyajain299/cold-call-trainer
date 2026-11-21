"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BankEntry } from "@/lib/answerBank";
import { addAnswer, approveAnswer, removeAnswer, saveAnswer } from "@/lib/sheetActions";
import { dateTime } from "@/lib/format";

const field = "w-full rounded-lg border bg-transparent px-3 py-2 text-sm";
const NEEDS: Record<string, number> = { no_answer: 0, conflict: 1, check: 2, ok: 3 };

export function Badge({ e }: { e: BankEntry }) {
  if (e.status === "ok") return null;
  const text =
    e.status === "no_answer"
      ? "No answer yet"
      : e.status === "conflict"
        ? "Past answers disagree"
        : `Check this: ${e.claims.map((c) => `"${c.text}"`).join(", ")}`;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium">
      <span aria-hidden className={`inline-block size-2 rounded-full ${e.status === "no_answer" ? "bg-zinc-400" : "bg-orange-500"}`} />
      {text}
    </span>
  );
}

export function EntryForm({
  initial,
  onSave,
  onCancel,
  pending,
  saveLabel,
}: {
  initial: { question: string; answer: string; triggers: string };
  onSave: (v: { question: string; answer: string; triggers: string[] }) => void;
  onCancel: () => void;
  pending: boolean;
  saveLabel: string;
}) {
  const [v, setV] = useState(initial);
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">They say</span>
        <input value={v.question} onChange={(e) => setV({ ...v, question: e.target.value })} className={field} placeholder="e.g. Do you work on weekends?" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">You say</span>
        <textarea value={v.answer} onChange={(e) => setV({ ...v, answer: e.target.value })} rows={3} className={field} placeholder="One or two short sentences you can read out." />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Extra trigger words (optional)</span>
        <input value={v.triggers} onChange={(e) => setV({ ...v, triggers: e.target.value })} className={field} placeholder="e.g. weekend, Saturday, Sunday" />
        <span className="text-xs text-zinc-500">Words that should light this answer up during a call, separated by commas.</span>
      </label>
      <div className="flex gap-2">
        <button
          disabled={pending || !v.question.trim()}
          onClick={() => onSave({ question: v.question, answer: v.answer, triggers: v.triggers.split(",").map((t) => t.trim()).filter(Boolean) })}
          className="rounded-full bg-foreground px-4 py-1.5 text-sm text-background disabled:opacity-50"
        >
          {pending ? "Saving…" : saveLabel}
        </button>
        <button onClick={onCancel} disabled={pending} className="rounded-full border px-4 py-1.5 text-sm">Cancel</button>
      </div>
    </div>
  );
}

/** The project's answer bank: built from past calls for free, editable, with checks for unbacked promises. */
export function AnswerBankEditor({ presetId, bank, hasFacts }: { presetId: string; bank: BankEntry[]; hasFacts: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = (fn: () => Promise<{ error?: string }>, done?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.error) return setMessage(res.error);
      setMessage(null);
      done?.();
      router.refresh();
    });

  const sorted = [...bank].sort((a, b) => NEEDS[a.status] - NEEDS[b.status] || b.sources.length - a.sources.length);
  const needs = bank.filter((e) => e.status !== "ok").length;

  return (
    <section className="flex flex-col gap-3 print:hidden" aria-labelledby="bank-title">
      <div>
        <h2 id="bank-title" className="text-xl font-semibold">Answer bank</h2>
        <p className="text-sm text-zinc-500">
          Questions you were asked in this project&apos;s calls, with the best answer to read out. It fills in by itself after each scored call. During a call, the right one lights up.
          {needs > 0 && ` ${needs} need you.`}
        </p>
        {!hasFacts && bank.some((e) => e.status === "check") && (
          <p className="mt-2 text-sm">
            Tip: add the real numbers (renewal, cost of changes, delivery time) under <span className="font-medium">Facts you can promise</span> on the project. Answers that match them stop showing &ldquo;Check this&rdquo;.
          </p>
        )}
      </div>

      {message && <p role="alert" className="text-sm text-red-600">{message}</p>}

      {sorted.length === 0 && !adding && <p className="rounded-lg border border-dashed p-3 text-sm text-zinc-500">Nothing yet. After your first scored call, the questions you found hard appear here. You can also add your own.</p>}

      <ul className="flex flex-col divide-y rounded-lg border">
        {sorted.map((e) => (
          <li key={e.key} className="flex flex-col gap-2 p-3">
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
                <p className="font-medium leading-snug">{e.question}</p>
                {e.answer ? <p className="leading-snug">{e.answer}</p> : <p className="text-sm text-zinc-500">Write the answer you want to read out next time.</p>}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-zinc-500">
                  <Badge e={e} />
                  {e.sources.length > 1 && <span>Asked in {e.sources.length} calls</span>}
                  {e.sources.length === 1 && <span>From the call on {dateTime.format(e.sources[0].date)}</span>}
                  {e.origin === "sheet" && <span>Generic reply from the cheat sheet</span>}
                  {e.origin === "mine" && <span>Added by you</span>}
                  {e.edited && e.origin !== "mine" && <span>Edited by you</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setEditing(e.key)} disabled={pending} className="rounded-full border px-3 py-1 text-sm">
                    {e.answer ? "Edit" : "Write answer"}
                  </button>
                  {(e.status === "check" || e.status === "conflict") && (
                    <>
                      <button
                        onClick={() => run(() => approveAnswer(presetId, e.key, e.answer, true))}
                        disabled={pending}
                        title="Also saves this answer in the project's facts, so your next script uses it and other answers saying the same pass the check."
                        className="rounded-full bg-foreground px-3 py-1 text-sm text-background disabled:opacity-50"
                      >
                        True: approve and add to facts
                      </button>
                      <button onClick={() => run(() => approveAnswer(presetId, e.key, e.answer))} disabled={pending} className="rounded-full border px-3 py-1 text-sm">
                        Approve this answer only
                      </button>
                    </>
                  )}
                  <button onClick={() => run(() => removeAnswer(presetId, e.key))} disabled={pending} className="rounded-full px-3 py-1 text-sm text-zinc-500 underline">
                    Delete
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>

      {adding ? (
        <div className="rounded-lg border p-3">
          <EntryForm
            initial={{ question: "", answer: "", triggers: "" }}
            pending={pending}
            saveLabel="Add answer"
            onCancel={() => setAdding(false)}
            onSave={(v) => run(() => addAnswer(presetId, v), () => setAdding(false))}
          />
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="self-start rounded-full border px-4 py-1.5 text-sm">Add my own</button>
      )}
    </section>
  );
}
