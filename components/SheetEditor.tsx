"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { defaultChoices, scriptSteps, type Proposal, type Section } from "@/lib/sheetModel";
import type { Personal } from "@/lib/sheetData";
import { applyProposal, proposeBackup, proposeScript, saveSheet } from "@/lib/sheetActions";
import { SheetBody } from "@/components/SheetBody";

const same = (a: string[], b: string[]) => a.join("\n").trim() === b.join("\n").trim();

/** Before/after for every section the AI rewrote. The user's own edits are kept unless they pick the new text. */
function Review({ proposal, onApply, onDiscard, pending }: { proposal: Proposal; onApply: (c: Record<string, "mine" | "new">) => void; onDiscard: () => void; pending: boolean }) {
  const [choices, setChoices] = useState(() => defaultChoices(proposal));
  const rows = proposal.rows.filter((r) => !same(r.current, r.proposed));
  const flagged = rows.filter((r) => r.flags.length > 0).length;

  return (
    <section className="flex flex-col gap-4 rounded-lg border-2 border-foreground p-4" aria-label="Review the new draft">
      <div>
        <h2 className="text-lg font-semibold">{proposal.kind === "script" ? "New script: choose what to keep" : "New backup sections: choose what to keep"}</h2>
        <p className="text-sm text-zinc-500">
          Nothing is saved yet. Sections you edited keep your words unless you pick the new version.
          {rows.length === 0 && " The new draft is the same as what you have."}
          {flagged > 0 && ` ${flagged} new ${flagged === 1 ? "section has" : "sections have"} a number or promise that is not in your project facts.`}
        </p>
      </div>
      {rows.map((r) => (
        <fieldset key={r.id} className="flex flex-col gap-2 border-t pt-3">
          <legend className="font-semibold">
            {r.title}
            {r.edited && <span className="ml-2 text-xs font-normal text-zinc-500">you edited this</span>}
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["mine", "new"] as const).map((which) => {
              const lines = which === "mine" ? r.current : r.proposed;
              const on = choices[r.id] === which;
              return (
                <label key={which} className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm ${on ? "border-foreground ring-1 ring-foreground" : ""}`}>
                  <span className="flex items-center gap-2 font-medium">
                    <input type="radio" name={r.id} checked={on} onChange={() => setChoices((c) => ({ ...c, [r.id]: which }))} />
                    {which === "mine" ? "Keep mine" : "Use new"}
                  </span>
                  {lines.length === 0 ? <span className="text-zinc-500">(empty)</span> : lines.map((l, i) => <span key={i} className="leading-snug">{l}</span>)}
                  {which === "new" && r.flags.length > 0 && (
                    <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium">
                      <span aria-hidden className="inline-block size-2 rounded-full bg-orange-500" />
                      Check this: {r.flags.map((f) => `"${f}"`).join(", ")}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      <div className="flex gap-2">
        <button onClick={() => onApply(choices)} disabled={pending} className="rounded-full bg-foreground px-4 py-1.5 text-sm text-background disabled:opacity-50">
          {pending ? "Saving…" : "Save my choices"}
        </button>
        <button onClick={onDiscard} disabled={pending} className="rounded-full border px-4 py-1.5 text-sm">Discard the draft</button>
      </div>
    </section>
  );
}

export function SheetEditor({
  presetId,
  initial,
  generatedAt,
  scriptWritten,
  personal,
}: {
  presetId: string;
  initial: Section[];
  generatedAt: number | null;
  /** The AI has written this project's script before. */
  scriptWritten: boolean;
  personal: Personal;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const beginEdit = () => {
    setDraft(Object.fromEntries(initial.map((s) => [s.id, s.lines.join("\n")])));
    setMessage(null);
    setEditing(true);
  };

  const save = () =>
    start(async () => {
      const res = await saveSheet(
        presetId,
        initial.map((s) => ({ id: s.id, lines: (draft[s.id] ?? "").split("\n") })),
      );
      if (res.error) return setMessage(res.error);
      setEditing(false);
      setMessage("Saved.");
      router.refresh();
    });

  const propose = (kind: Proposal["kind"]) => {
    const ok = window.confirm(
      kind === "script"
        ? `${scriptWritten ? "Rewrite" : "Write"} the call script word for word from this project? It costs about $0.06-0.10 in Anthropic credit and takes up to a minute. You see the result before anything is saved.`
        : "Write backup questions, objection replies, ask options and proof for this offer? It costs about $0.02 in Anthropic credit. You see the result before anything is saved.",
    );
    if (!ok) return;
    setMessage(null);
    setWorking(kind);
    start(async () => {
      const res = kind === "script" ? await proposeScript(presetId) : await proposeBackup(presetId);
      setWorking(null);
      if (res.error || !res.proposal) return setMessage(res.error ?? "Nothing came back. Try again.");
      setProposal(res.proposal);
    });
  };

  const apply = (choices: Record<string, "mine" | "new">) =>
    start(async () => {
      if (!proposal) return;
      const res = await applyProposal(presetId, proposal, choices);
      if (res.error) return setMessage(res.error);
      setProposal(null);
      setMessage("Saved.");
      router.refresh();
    });

  const busy = pending || editing || proposal !== null;
  const steps = scriptSteps(initial);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button onClick={() => propose("script")} disabled={busy} className="rounded-full bg-foreground px-4 py-1.5 text-sm text-background disabled:opacity-50">
          {working === "script" ? "Writing the script… (up to a minute)" : scriptWritten ? "Rewrite script" : "Write my script"}
        </button>
        <button onClick={() => propose("backup")} disabled={busy} className="rounded-full border px-4 py-1.5 text-sm disabled:opacity-50">
          {working === "backup" ? "Working… (up to 30 seconds)" : generatedAt ? "Rewrite backup sections" : "Write backup sections"}
        </button>
        {!editing && (
          <button onClick={beginEdit} disabled={busy} className="rounded-full border px-4 py-1.5 text-sm disabled:opacity-50">Edit</button>
        )}
        <button onClick={() => window.print()} className="rounded-full border px-4 py-1.5 text-sm">Print</button>
        {message && <span className="text-sm text-zinc-500" role="status">{message}</span>}
      </div>

      {!scriptWritten && !editing && !proposal && steps.length > 0 && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-zinc-500 print:hidden">
          The script below is a template with [blanks]. &ldquo;Write my script&rdquo; fills every step with real words from your project, your saved prospect types and your best lines from past calls. Only [Name] and [Business] stay; they are filled from the lead card during the call.
        </p>
      )}

      {proposal && <Review proposal={proposal} pending={pending} onApply={apply} onDiscard={() => setProposal(null)} />}

      {editing ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-zinc-500">One item per line. Script steps are your exact words. [Name] and [Business] are filled in from the lead card during the call; replace every other [bracket] with a true fact. Empty lines are removed.</p>
          {initial.map((s) => (
            <label key={s.id} className="flex flex-col gap-1">
              <span className="font-semibold">{s.title}</span>
              <span className="text-xs text-zinc-500">{s.hint}</span>
              <textarea
                value={draft[s.id] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [s.id]: e.target.value }))}
                rows={Math.max(3, (draft[s.id] ?? "").split("\n").length + 1)}
                className="w-full rounded-lg border bg-transparent px-3 py-2 text-sm"
              />
            </label>
          ))}
          <div className="flex gap-2">
            <button onClick={save} disabled={pending} className="rounded-full bg-foreground px-4 py-1.5 text-sm text-background disabled:opacity-50">
              {pending ? "Saving…" : "Save"}
            </button>
            <button onClick={() => setEditing(false)} disabled={pending} className="rounded-full border px-4 py-1.5 text-sm">Cancel</button>
          </div>
        </div>
      ) : (
        <SheetBody sections={initial} personal={personal} />
      )}
    </div>
  );
}
