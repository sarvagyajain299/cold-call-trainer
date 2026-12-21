"use client";

import Link from "next/link";
import { requestLeave } from "@/lib/leaveGuard";

/** Top-left logo on every page; it always goes to the home page. It sits at the top and scrolls away with the page. */
export default function HomeLogo() {
  return (
    <Link
      href="/"
      // A live call takes over: it asks, hangs up, saves, then goes home itself.
      onClick={(e) => {
        if (!requestLeave()) e.preventDefault();
      }}
      aria-label="Cold Call Trainer, go to home"
      title="Home"
      className="absolute left-4 top-4 z-50 flex h-9 items-center gap-2 rounded-full border bg-background pl-1.5 pr-3 text-sm font-semibold shadow-sm hover:bg-zinc-100 dark:hover:bg-zinc-900 print:hidden"
    >
      <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
          <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8z" />
        </svg>
      </span>
      <span>Cold Call Trainer</span>
    </Link>
  );
}
