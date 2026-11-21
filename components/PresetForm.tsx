"use client";

import { useActionState } from "react";
import Link from "next/link";
import { createPreset, updatePreset } from "@/lib/actions";
import type { Preset } from "@/db/schema";

const field = "w-full rounded-lg border bg-transparent px-3 py-2 text-sm";
const hint = "text-xs text-zinc-500";

/** New project, or editing one when `preset` is given. */
export function PresetForm({ preset }: { preset?: Preset }) {
  const [state, action, pending] = useActionState(preset ? updatePreset.bind(null, preset.id) : createPreset, undefined);

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Project name
        <input name="name" defaultValue={preset?.name} className={field} placeholder="e.g. Website redesign for dentists" required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Your name (optional)
          <input name="callerName" defaultValue={preset?.callerName} className={field} placeholder="e.g. Sam" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Your company (optional)
          <input name="company" defaultValue={preset?.company} className={field} placeholder="e.g. Acme Studio" />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        What you sell
        <textarea name="offer" rows={4} defaultValue={preset?.offer} className={field} placeholder="Describe the service and the result it gets customers." required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Price or range (optional)
        <input name="price" defaultValue={preset?.price} className={field} placeholder="e.g. $1,500 setup + $300/month" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Facts you can promise (optional)
        <textarea
          name="facts"
          rows={4}
          defaultValue={preset?.facts}
          className={field}
          placeholder={"One per line, e.g.\nRenewal from year 2: 100 AED a year\nSmall changes: free in year 1\nReady in 5 working days"}
        />
        <span className={hint}>Renewal cost, cost of changes, delivery time, what is included. The script uses only these and the offer. Any other number or promise in your answers shows &ldquo;Check this&rdquo;.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Ideal customer (optional)
        <textarea name="idealCustomer" rows={2} defaultValue={preset?.idealCustomer} className={field} placeholder="Who gets the most value?" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Goal of the call
        <input name="callGoal" defaultValue={preset?.callGoal} className={field} placeholder="e.g. Book a 20-minute video demo" required />
      </label>
      {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-full bg-foreground px-5 py-2 text-sm text-background disabled:opacity-50">
          {pending ? "Saving…" : preset ? "Save changes" : "Save project"}
        </button>
        {preset && <Link href={`/projects/${preset.id}`} className="text-sm underline">Cancel</Link>}
      </div>
    </form>
  );
}
