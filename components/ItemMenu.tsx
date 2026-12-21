"use client";

import Link from "next/link";
import { useEffect, useImperativeHandle, useRef, useState, useTransition, type ReactNode, type Ref } from "react";
import { useRouter } from "next/navigation";

type DeleteInfo = {
  /** What is being deleted, e.g. "this call". */
  what: string;
  /** The item's name, shown so you know exactly which one. */
  name: string;
  /** Extra lines about what else goes with it. */
  details: string[];
  /** If set, you must type this word before Delete unlocks. */
  confirmWord?: string;
  onConfirm: () => Promise<void>;
};

type Props = {
  children: ReactNode;
  /** Short name for screen readers, e.g. "project Test project". */
  label: string;
  editHref?: string;
  /** Menu text for the edit link. */
  editLabel?: string;
  remove: DeleteInfo;
};

const MENU_W = 176;

/**
 * Wraps a list row with a "⋯" menu. Right-clicking the row opens the same menu at the pointer.
 * Delete always goes through a confirmation dialog.
 */
export default function ItemMenu({ children, label, editHref, editLabel = "Edit project", remove }: Props) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<ConfirmHandle>(null);

  const openAt = (x: number, y: number) =>
    setAt({ x: Math.max(8, Math.min(x, window.innerWidth - MENU_W - 8)), y: Math.min(y, window.innerHeight - 110) });

  useEffect(() => {
    if (!at) return;
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const close = (e: Event) => {
      if (e instanceof MouseEvent && menu.current?.contains(e.target as Node)) return;
      setAt(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAt(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [at]);

  return (
    <div
      className="flex items-center gap-1"
      onContextMenu={(e) => {
        e.preventDefault();
        openAt(e.clientX, e.clientY);
      }}
    >
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        aria-label={`More options for ${label}`}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        title="More options"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          openAt(r.right - MENU_W, r.bottom + 4);
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-foreground dark:hover:bg-zinc-900"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>

      {at && (
        <div
          ref={menu}
          role="menu"
          aria-label={`Options for ${label}`}
          style={{ left: at.x, top: at.y, width: MENU_W }}
          className="fixed z-[60] flex flex-col rounded-lg border bg-background p-1 text-sm shadow-lg"
        >
          {editHref && (
            <Link role="menuitem" href={editHref} onClick={() => setAt(null)} className="rounded-md px-3 py-2 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none dark:hover:bg-zinc-900 dark:focus:bg-zinc-900">
              {editLabel}
            </Link>
          )}
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setAt(null);
              dialog.current?.open();
            }}
            className="rounded-md px-3 py-2 text-left text-red-600 hover:bg-red-50 focus:bg-red-50 focus:outline-none dark:text-red-400 dark:hover:bg-red-950 dark:focus:bg-red-950"
          >
            Delete…
          </button>
        </div>
      )}

      <ConfirmDelete ref={dialog} {...remove} />
    </div>
  );
}

type ConfirmHandle = { open: () => void };

function ConfirmDelete({ ref, what, name, details, confirmWord, onConfirm }: DeleteInfo & { ref: Ref<ConfirmHandle> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const unlocked = !confirmWord || typed.trim().toLowerCase() === confirmWord.toLowerCase();

  useImperativeHandle(ref, () => ({
    open() {
      setTyped("");
      setError(null);
      dialog.current?.showModal();
    },
  }));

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
    <dialog
      ref={dialog}
      onClick={(e) => e.target === dialog.current && !pending && dialog.current?.close()}
      onContextMenu={(e) => e.stopPropagation()}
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
  );
}
