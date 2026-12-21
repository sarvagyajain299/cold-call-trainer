"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type Props = {
  /** What is being deleted, shown in the dialog title, e.g. "this call". */
  what: string;
  /** The item's name, shown in bold so you know exactly which one. */
  name: string;
  /** Extra lines about what else goes with it. */
  details: string[];
  /** If set, you must type this word before Delete unlocks. */
  confirmWord?: string;
  onConfirm: () => Promise<void>;
};

/** A small bin button that opens a confirmation dialog. Nothing is deleted until you press the red button. */
export default function DeleteButton({ what, name, details, confirmWord, onConfirm }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const unlocked = !confirmWord || typed.trim().toLowerCase() === confirmWord.toLowerCase();

  function open() {
    setTyped("");
    setError(null);
    dialog.current?.showModal();
  }

  function confirm() {
    if (!unlocked) return;
    start(async () => {
      try {
        await onConfirm();
        dialog.current?.close();
        router.refresh();
      } catch {
        setError("Could not delete. Please try again.");
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={`Delete ${what}: ${name}`}
        title={`Delete ${what}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
        </svg>
      </button>

      <dialog
        ref={dialog}
        onClick={(e) => e.target === dialog.current && !pending && dialog.current?.close()}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50"
      >
        <div className="flex flex-col gap-4 p-5">
          <h2 className="text-lg font-semibold">Delete {what}?</h2>
          <p className="break-words text-sm font-medium">{name}</p>
          <ul className="list-disc pl-5 text-sm text-zinc-600 dark:text-zinc-400">
            {details.map((d) => (
              <li key={d}>{d}</li>
            ))}
            <li className="font-medium text-red-600 dark:text-red-400">This cannot be undone.</li>
          </ul>

          {confirmWord && (
            <label className="flex flex-col gap-1 text-sm">
              <span>
                Type <strong>{confirmWord}</strong> to confirm
              </span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && confirm()}
                autoComplete="off"
                className="rounded-lg border bg-transparent px-3 py-2"
              />
            </label>
          )}

          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => dialog.current?.close()}
              disabled={pending}
              className="rounded-full border px-4 py-1.5 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-900"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirm}
              disabled={!unlocked || pending}
              className="rounded-full bg-red-600 px-4 py-1.5 text-sm text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pending ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
