"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const WAITS_MS = [0, 5_000, 15_000, 30_000, 60_000];

/** Rendered only while a cost is still an early estimate: checks for the real figure a few times, then stops. */
export function CostRefresh() {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async (attempt: number) => {
      const res = await fetch("/api/costs/refresh", { method: "POST" }).catch(() => null);
      const data = res?.ok ? ((await res.json().catch(() => null)) as { updated: number; pending: number } | null) : null;
      if (stopped) return;
      if (data?.updated) router.refresh();
      if (data?.pending !== 0) schedule(attempt + 1);
    };
    const schedule = (attempt: number) => {
      if (attempt < WAITS_MS.length) timer = setTimeout(() => void check(attempt), WAITS_MS[attempt]);
    };
    schedule(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [router]);

  return null;
}
