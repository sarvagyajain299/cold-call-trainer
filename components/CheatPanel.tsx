"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { fillScript as fillWith, objectionReplies, scriptBlanks, scriptSteps, type Caller, type Section } from "@/lib/sheetModel";
import type { Personal } from "@/lib/sheetData";
import type { BankEntry } from "@/lib/answerBank";
import type { LeadCard } from "@/lib/lead";
import { SheetBody } from "@/components/SheetBody";

const KEY = "cheatsheet-panel";
const EVENT = "cheatsheet-panel-change";
let memory: boolean | null = null; // used if localStorage is blocked

function read(): boolean {
  if (memory !== null) return memory;
  try {
    return localStorage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
}

/** Shown by default; the choice is remembered on this computer. */
export function usePanelPref(): [boolean, (v: boolean) => void] {
  const visible = useSyncExternalStore(
    (cb) => {
      window.addEventListener(EVENT, cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(EVENT, cb);
        window.removeEventListener("storage", cb);
      };
    },
    read,
    () => true,
  );
  const set = (v: boolean) => {
    memory = v;
    try {
      localStorage.setItem(KEY, v ? "shown" : "hidden");
    } catch {
      // the in-memory value still applies for this visit
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [visible, set];
}

export type PanelData = {
  presetId: string;
  sections: Section[];
  generated: boolean;
  personal: Personal;
  /** Answers that can light up during the call (they have an answer to read). */
  bank: BankEntry[];
  /** Who is calling, from the project: fills [You] and [Company]. */
  me: Caller;
  /** A line from a lesson, pinned at the top for this call ("Try it on ... again"). */
  cueCard?: { label: string; line: string } | null;
};

export type Highlight = { entry: BankEntry; via: "words" | "ai" | "tap" } | null;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function CheckTag({ entry }: { entry: BankEntry }) {
  if (entry.status !== "check" && entry.status !== "conflict") return null;
  const what = entry.status === "conflict" ? "Past answers disagree" : `Check this${entry.claims.length ? `: ${entry.claims.map((c) => c.text).slice(0, 2).join(", ")}` : ""}`;
  return (
    <span className="inline-flex items-center rounded-full bg-ios-fill px-2.5 py-0.5 text-[13px] font-semibold text-ios-label" title="Not in your project facts yet. Approve it on the cheat sheet page.">
      <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-ios-orange" />
      {what}
    </span>
  );
}

function AnswerNow({ highlight, fillScript, onDismiss }: { highlight: Highlight; fillScript: (t: string) => string; onDismiss: () => void }) {
  if (!highlight) {
    return (
      <section aria-live="polite" className="rounded-2xl border border-dashed border-ios-sep px-4 py-3 text-[15px] text-ios-label-2">
        When they ask something you have an answer for, it shows here.
      </section>
    );
  }
  const { entry } = highlight;
  return (
    <section
      key={`${entry.key}-${highlight.via}`}
      aria-live="polite"
      aria-label="Answer to read now"
      className="lesson-fade-up relative rounded-2xl border-2 border-ios-blue bg-ios-surface p-4 pr-11 shadow-sm"
    >
      <p className="text-[15px] leading-snug text-ios-label-2">They asked: {clip(fillScript(entry.question), 120)}</p>
      <p className="mt-2 text-[24px] font-semibold leading-[1.3] text-ios-label" style={{ textWrap: "pretty" }}>
        {fillScript(entry.answer)}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CheckTag entry={entry} />
        {entry.sources.length > 1 && <span className="text-[13px] text-ios-label-2">Asked in {entry.sources.length} calls</span>}
      </div>
      <button
        onClick={onDismiss}
        aria-label="Dismiss this answer"
        className="absolute right-2 top-2 grid size-9 place-items-center rounded-full text-[22px] leading-none text-ios-label-2 transition-colors duration-150 hover:bg-ios-fill hover:text-ios-label"
      >
        ×
      </button>
    </section>
  );
}

export function CheatPanel({
  data,
  profile,
  visible,
  onToggle,
  lead,
  highlight,
  onHighlight,
  step,
  onStep,
}: {
  data: PanelData;
  profile: string;
  visible: boolean;
  onToggle: (v: boolean) => void;
  lead: LeadCard | null;
  highlight: Highlight;
  onHighlight: (h: Highlight) => void;
  step: number;
  onStep: (i: number) => void;
}) {
  if (!visible) {
    return (
      <aside className="lg:w-72 lg:shrink-0">
        <button onClick={() => onToggle(true)} className="rounded-full border px-4 py-1.5 text-sm">Show script</button>
      </aside>
    );
  }

  const steps = scriptSteps(data.sections);
  const blanks = scriptBlanks(data.sections, data.me);
  const fillScript = (t: string) => fillWith(t, lead, data.me);
  const calling = clip(profile.split("\n").find((l) => l.trim()) ?? "", 110);
  const sheetReplies = objectionReplies(data.sections);

  return (
    <aside
      className="lessons flex flex-col gap-3 rounded-3xl p-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:w-[30rem] lg:shrink-0 lg:overflow-y-auto"
      aria-label="Call script and answers"
    >
      <div className="flex items-center justify-between px-1">
        <h2 className="text-[15px] font-semibold text-ios-label-2">Script and answers</h2>
        <button onClick={() => onToggle(false)} className="rounded-full px-3 py-1 text-[15px] text-ios-blue hover:bg-ios-fill">Hide</button>
      </div>

      <AnswerNow highlight={highlight} fillScript={fillScript} onDismiss={() => onHighlight(null)} />

      {data.cueCard && (
        <section className="rounded-2xl bg-ios-surface px-4 py-3" aria-label="From your lesson">
          <p className="text-[13px] font-semibold text-ios-label-2">From your lesson · {data.cueCard.label}</p>
          <p className="mt-1 text-[17px] font-semibold leading-snug">{fillScript(data.cueCard.line)}</p>
        </section>
      )}

      {data.personal.focus && (
        <p className="px-1 text-[15px] leading-snug"><span className="font-semibold">Focus: </span>{clip(data.personal.focus, 160)}</p>
      )}

      <section className="rounded-2xl bg-ios-surface p-2" aria-label="Call script">
        {blanks.length > 0 && (
          <p className="m-1 rounded-xl bg-ios-fill px-3 py-2 text-[13px] text-ios-label-2">
            Still to fill in: {blanks.join(", ")}.{" "}
            <Link href={`/cheatsheet/${data.presetId}`} target="_blank" className="text-ios-blue underline">Edit script</Link> (new tab)
          </p>
        )}
        <ol className="flex flex-col">
          {steps.map((s, i) => {
            const now = i === step;
            return (
              <li key={s.id}>
                <button
                  onClick={() => onStep(i)}
                  aria-current={now ? "step" : undefined}
                  className={`w-full rounded-xl px-3 py-2 text-left transition-colors duration-150 ${now ? "bg-ios-fill" : "hover:bg-ios-fill/60"}`}
                >
                  <span className="block text-[13px] font-semibold text-ios-label-2">{s.title}</span>
                  {s.lines.map((l, j) => (
                    <span key={j} className={`block leading-snug ${now ? "text-[20px] font-semibold text-ios-label" : "text-[16px] text-ios-label-2"}`}>
                      {fillScript(l)}
                    </span>
                  ))}
                  {now && <span className="mt-1 block text-[13px] text-ios-label-2">{s.hint}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {data.bank.length > 0 && (
        <details className="rounded-2xl bg-ios-surface px-4 py-3">
          <summary className="cursor-pointer text-[15px] font-semibold">All answers ({data.bank.length})</summary>
          <p className="mt-1 text-[13px] text-ios-label-2">Tap one to show it big.</p>
          <ul className="mt-2 flex flex-col">
            {data.bank.map((e) => (
              <li key={e.key}>
                <button
                  onClick={() => onHighlight({ entry: e, via: "tap" })}
                  className="w-full rounded-lg px-2 py-1.5 text-left text-[15px] leading-snug hover:bg-ios-fill"
                >
                  <span className="font-semibold">{clip(fillScript(e.question), 70)}</span>
                  {(e.status === "check" || e.status === "conflict") && <span aria-label="Check this" className="ml-1.5 inline-block size-2 rounded-full bg-ios-orange align-middle" />}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!data.generated && sheetReplies.length === 0 && (
        <p className="px-1 text-[13px] text-ios-label-2">
          No backup replies written for this offer yet.{" "}
          <Link href={`/cheatsheet/${data.presetId}`} target="_blank" className="text-ios-blue underline">Create them</Link> (new tab)
        </p>
      )}

      {calling && <p className="px-1 text-[13px] text-ios-label-2">Calling: {calling}</p>}

      <details className="rounded-2xl bg-ios-surface px-4 py-3 text-[15px]">
        <summary className="cursor-pointer font-semibold">Backup cheat sheet</summary>
        <div className="mt-3 max-h-[50vh] overflow-y-auto pr-1">
          <SheetBody sections={data.sections} compact hideScript />
        </div>
      </details>
    </aside>
  );
}
