"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { PitchDetector } from "pitchy";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheatPanel, usePanelPref, type Highlight, type PanelData } from "@/components/CheatPanel";
import { looksLikeQuestion, matchAnswer, nextScriptStep } from "@/lib/liveMatch";
import { scriptSteps } from "@/lib/sheetModel";
import { LeadCard } from "@/components/LeadCard";
import type { LeadCard as Lead } from "@/lib/lead";
import { LEAVE_REQUEST } from "@/lib/leaveGuard";
import {
  ConversationProvider,
  useConversationControls,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react";

type Phase = "ready" | "connecting" | "live" | "ended" | "error";

type Props = {
  sessionId: string;
  presetName: string;
  callGoal: string;
  profile: string;
  sheet: PanelData;
};

type Prepared = {
  signedUrl: string;
  dynamicVariables: Record<string, string>;
  overrides: Record<string, unknown>;
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

type VoiceSample = [number, number, number, number];

/** Reads loudness and pitch from the mic about 10 times a second; the server turns these into tone feedback. */
function startVoiceSampler(stream: MediaStream, out: VoiceSample[]) {
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);

  const buf = new Float32Array(analyser.fftSize);
  const detector = PitchDetector.forFloat32Array(analyser.fftSize);
  const t0 = performance.now();

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const rms = Math.sqrt(sum / buf.length);
    const db = 20 * Math.log10(Math.max(rms, 1e-6));
    const [pitch, clarity] = detector.findPitch(buf, ctx.sampleRate);
    out.push([
      Math.round(((performance.now() - t0) / 1000) * 10) / 10,
      Math.round(db * 10) / 10,
      db > -55 && clarity > 0.8 ? Math.round(pitch) : 0,
      Math.round(clarity * 100) / 100,
    ]);
  }, 100);

  return () => {
    clearInterval(timer);
    if (ctx.state !== "closed") void ctx.close().catch(() => undefined);
  };
}

export function CallScreen(props: Props) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [prep, setPrep] = useState<"loading" | "ready" | "failed">("loading");
  const [lead, setLead] = useState<Lead | null>(null);
  const [lineUsed, setLineUsed] = useState(false);

  const conversationId = useRef<string | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const finished = useRef(false);
  const voiceSamples = useRef<VoiceSample[]>([]);
  const stopSampler = useRef<(() => void) | null>(null);
  const [panelVisible, setPanelVisible] = usePanelPref();
  const sheetShown = useRef(false);

  // Live highlight: what the prospect says lights up a saved answer; what you say moves the script on.
  const [highlight, setHighlight] = useState<Highlight>(null);
  const [step, setStep] = useState(0);
  const lookupSeq = useRef(0);
  const lookupBusy = useRef(false);
  const stepLines = scriptSteps(props.sheet.sections).map((s) => s.lines);
  const bank = props.sheet.bank;

  const onLine = useCallback(
    (text: string, source: "ai" | "user") => {
      try {
        if (source === "user") {
          setStep((s) => nextScriptStep(text, stepLines, s));
          return;
        }
        const seq = ++lookupSeq.current;
        const local = matchAnswer(text, bank);
        if (local) return setHighlight({ entry: local.entry, via: "words" });
        // Keywords missed: ask the small model, once at a time, and drop the reply if they have moved on.
        if (!looksLikeQuestion(text) || lookupBusy.current || bank.length === 0) return;
        lookupBusy.current = true;
        fetch(`/api/call/${props.sessionId}/match`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        })
          .then((r) => r.json())
          .then((d: { key?: string | null }) => {
            const hit = d.key ? bank.find((e) => e.key === d.key) : null;
            if (hit && seq === lookupSeq.current) setHighlight({ entry: hit, via: "ai" });
          })
          .catch(() => undefined)
          .finally(() => {
            lookupBusy.current = false;
          });
      } catch (err) {
        console.error("live highlight failed", err); // never let this touch the call
      }
    },
    // stepLines is rebuilt each render from the same sections; its content only changes on reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bank, props.sessionId],
  );

  // Dev only: try the highlight without a real call. In the console: __cheat("what does it cost?") or __cheat("hi", "user").
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __cheat?: (t: string, s?: "ai" | "user") => void };
    w.__cheat = (t, src = "ai") => onLine(t, src);
    return () => {
      delete w.__cheat;
    };
  }, [onLine]);

  // Remember whether the cheat sheet was on screen at any point while the call was live.
  useEffect(() => {
    if (phase === "live" && panelVisible) sheetShown.current = true;
  }, [phase, panelVisible]);

  const releaseMic = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  // Runs once per call, whether you hang up, the prospect hangs up, the line drops, or you leave with Home.
  // Every caller gets the same promise, so anyone can wait until the call is fully saved.
  const finishing = useRef<Promise<void> | null>(null);
  const saveCall = useCallback(async () => {
    if (finished.current) return;
    finished.current = true;

    const rec = recorder.current;
    const stopped = new Promise<void>((resolve) => {
      if (!rec || rec.state === "inactive") return resolve();
      rec.addEventListener("stop", () => resolve(), { once: true });
      rec.stop();
    });
    await stopped;
    stopSampler.current?.();
    stopSampler.current = null;
    releaseMic();

    try {
      if (voiceSamples.current.length > 0) {
        await fetch(`/api/call/${props.sessionId}/voice`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ samples: voiceSamples.current }),
        });
      }
      if (chunks.current.length > 0) {
        await fetch(`/api/call/${props.sessionId}/audio`, {
          method: "POST",
          body: new Blob(chunks.current, { type: "audio/webm" }),
        });
      }
      if (conversationId.current) {
        await fetch(`/api/call/${props.sessionId}/end`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId: conversationId.current, sheetShown: sheetShown.current }),
        });
      }
    } catch (err) {
      console.error("saving the call failed", err);
    }
    setPhase("ended");
  }, [props.sessionId, releaseMic]);
  const finish = useCallback((): Promise<void> => (finishing.current ??= saveCall()), [saveCall]);

  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(
    () => () => {
      stopSampler.current?.();
      releaseMic();
    },
    [releaseMic],
  );

  // Build the prospect while you read the brief, so pressing Call connects straight away.
  const runPrepare = useCallback(() => {
    fetch("/api/call/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: props.sessionId }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setLead(data.lead ?? null);
          return setPrep("ready");
        }
        setError(data.error ?? "Could not prepare the prospect.");
        setPrep("failed");
      })
      .catch(() => {
        setError("Could not reach the server.");
        setPrep("failed");
      });
  }, [props.sessionId]);

  const prepare = useCallback(() => {
    setPrep("loading");
    setError(null);
    runPrepare();
  }, [runPrepare]);

  useEffect(() => {
    runPrepare();
  }, [runPrepare]);

  return (
    <ConversationProvider
      onConnect={({ conversationId: id }) => {
        conversationId.current = id;
        if (stream.current) {
          const rec = new MediaRecorder(stream.current, { mimeType: "audio/webm;codecs=opus" });
          rec.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
          rec.start(1000);
          recorder.current = rec;
          voiceSamples.current = [];
          try {
            stopSampler.current = startVoiceSampler(stream.current, voiceSamples.current);
          } catch (err) {
            console.error("voice sampler unavailable", err); // the report still works without it
          }
        }
        setPhase("live");
      }}
      onDisconnect={() => void finish()}
      onMessage={({ message, source }) => {
        if (typeof message === "string" && message.trim()) onLine(message, source);
      }}
      onError={(message) => {
        console.error("conversation error", message);
        setError(typeof message === "string" ? message : "The call dropped.");
        setLineUsed(true);
      }}
    >
      <CallBody
        {...props}
        phase={phase}
        seconds={seconds}
        error={error}
        prep={prep}
        lead={lead}
        lineUsed={lineUsed}
        panelVisible={panelVisible}
        onPanelToggle={setPanelVisible}
        highlight={highlight}
        onHighlight={setHighlight}
        step={step}
        onStep={setStep}
        onLeave={finish}
        onRetryPrepare={prepare}
        onPreparing={async () => {
          setError(null);
          setPhase("connecting");
          try {
            stream.current = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: false },
            });
          } catch {
            setPhase("error");
            setError("Microphone access was blocked. Allow the mic for this site and try again.");
            return null;
          }
          const res = await fetch("/api/call/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId: props.sessionId }),
          });
          const data = await res.json();
          if (!res.ok) {
            releaseMic();
            setPhase("error");
            setError(data.error ?? "Could not start the call.");
            return null;
          }
          return data as Prepared;
        }}
        onFailed={(msg) => {
          releaseMic();
          setLineUsed(true); // the server has already marked this call as started
          setPhase("error");
          setError(msg);
        }}
      />
    </ConversationProvider>
  );
}

type BodyProps = Props & {
  phase: Phase;
  seconds: number;
  error: string | null;
  prep: "loading" | "ready" | "failed";
  lead: Lead | null;
  lineUsed: boolean;
  panelVisible: boolean;
  onPanelToggle: (v: boolean) => void;
  highlight: Highlight;
  onHighlight: (h: Highlight) => void;
  step: number;
  onStep: (i: number) => void;
  onLeave: () => Promise<void>;
  onRetryPrepare: () => void;
  onPreparing: () => Promise<Prepared | null>;
  onFailed: (msg: string) => void;
};

function SelfReview({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const go = async (withReview: boolean) => {
    setSaving(true);
    if (withReview && text.trim()) {
      await fetch(`/api/call/${sessionId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }).catch(() => undefined);
    }
    router.push(`/lessons/${sessionId}`);
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Before your lessons: how did it go?</span>
        <span className="text-zinc-500">What went well, and what would you redo? The coach will compare this with what really happened.</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          className="w-full rounded-lg border bg-transparent px-3 py-2 text-sm"
          placeholder="e.g. I got his name wrong, my goal was unclear, but the questions about his website went well."
        />
      </label>
      <div className="flex items-center gap-3">
        <button
          onClick={() => go(true)}
          disabled={saving}
          className="rounded-full bg-foreground px-5 py-2 text-sm text-background disabled:opacity-50"
        >
          {saving ? "Opening…" : "See my lessons"}
        </button>
        <button onClick={() => go(false)} disabled={saving} className="text-sm underline disabled:opacity-50">
          Skip
        </button>
      </div>
    </div>
  );
}

function CallBody({
  sessionId,
  phase,
  seconds,
  error,
  prep,
  lead,
  lineUsed,
  panelVisible,
  onPanelToggle,
  highlight,
  onHighlight,
  step,
  onStep,
  onLeave,
  sheet,
  onRetryPrepare,
  profile,
  presetName,
  callGoal,
  onPreparing,
  onFailed,
}: BodyProps) {
  const { startSession, endSession } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();

  // While dialling or on the call, the global Home button asks first, hangs up, waits for the save, then goes home.
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (phase !== "connecting" && phase !== "live") return;
    const onLeaveRequest = (e: Event) => {
      e.preventDefault(); // tell the Home button not to navigate
      if (leaving) return;
      if (!window.confirm("Hang up and go home? The call will be saved first, but you will skip the self-review.")) return;
      setLeaving(true);
      endSession();
      void onLeave().finally(() => router.push("/"));
    };
    window.addEventListener(LEAVE_REQUEST, onLeaveRequest);
    return () => window.removeEventListener(LEAVE_REQUEST, onLeaveRequest);
  }, [phase, leaving, endSession, onLeave, router]);

  const dial = async () => {
    const prepared = await onPreparing();
    if (!prepared) return;
    try {
      startSession({
        signedUrl: prepared.signedUrl,
        connectionType: "websocket",
        dynamicVariables: prepared.dynamicVariables,
        overrides: prepared.overrides as never,
      });
    } catch {
      onFailed("Could not connect the call.");
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 lg:flex-row lg:items-start lg:justify-center">
    <main className="flex w-full max-w-xl flex-col gap-6">
      <header>
        <p className="text-sm text-zinc-500">{presetName}</p>
        <h1 className="text-2xl font-semibold">Cold call</h1>
      </header>

      <section className="rounded-lg border p-4 text-sm">
        <p className="font-medium">Who you are calling</p>
        <div className="mt-2">
          {lead ? (
            <LeadCard lead={lead} />
          ) : prep === "loading" ? (
            <p className="text-zinc-500">Looking up the lead…</p>
          ) : null}
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-zinc-500">Prospect type you entered</summary>
          <p className="mt-1 whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{profile}</p>
        </details>
        <p className="mt-3 font-medium">Goal</p>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{callGoal}</p>
      </section>

      {phase === "ready" && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-zinc-500">
            Use headphones so the prospect does not hear themselves. When you press Call, the browser will ask for your mic.
            The prospect picks up and speaks first.
          </p>
          <button
            onClick={dial}
            disabled={prep !== "ready"}
            className="rounded-full bg-foreground px-5 py-3 text-background disabled:opacity-50"
          >
            {prep === "loading" ? "Getting the prospect ready…" : "Call"}
          </button>
          {prep === "failed" && (
            <button onClick={onRetryPrepare} className="self-start text-sm underline">Try preparing again</button>
          )}
        </div>
      )}

      {phase === "connecting" && <p className="text-sm text-zinc-500">Dialling…</p>}

      {phase === "live" && (
        <div className="flex flex-col items-center gap-4">
          <p className="text-4xl font-semibold tabular-nums">{fmt(seconds)}</p>
          <p className="text-sm text-zinc-500" aria-live="polite">
            {leaving ? "Saving the call, then going home…" : status !== "connected" ? "Connecting…" : isSpeaking ? "They are speaking" : "Listening to you"}
          </p>
          <button onClick={() => endSession()} className="rounded-full bg-red-600 px-6 py-3 text-white">
            Hang up
          </button>
        </div>
      )}

      {phase === "ended" && (
        <div className="flex flex-col gap-4">
          <p className="font-medium">Call ended · {fmt(seconds)}</p>
          <SelfReview sessionId={sessionId} />
        </div>
      )}

      {error && (
        <div role="alert" className="flex flex-col gap-2 rounded-lg border border-red-300 p-3 text-sm text-red-700">
          <p>{error}</p>
          {phase === "error" && !lineUsed && (
            <button onClick={dial} className="self-start rounded-full border px-4 py-1 text-red-700">Try again</button>
          )}
          {lineUsed && (
            <Link href="/" className="self-start underline">This call is used up. Start a new one from home.</Link>
          )}
        </div>
      )}
    </main>
    <CheatPanel
      data={sheet}
      profile={profile}
      visible={panelVisible}
      onToggle={onPanelToggle}
      lead={lead}
      highlight={highlight}
      onHighlight={onHighlight}
      step={step}
      onStep={onStep}
    />
    </div>
  );
}
