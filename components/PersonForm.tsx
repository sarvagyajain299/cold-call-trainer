"use client";

import { useActionState } from "react";
import { updatePerson } from "@/lib/actions";

const field = "w-full rounded-lg border bg-transparent px-3 py-2 text-sm";

type Fields = { name: string; role: string; businessName: string; city: string; country: string };

export function PersonForm({ personKey, person }: { personKey: string; person: Fields }) {
  const [state, action, pending] = useActionState(updatePerson.bind(null, personKey), undefined);

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input name="name" defaultValue={person.name} className={field} required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Role
        <input name="role" defaultValue={person.role} className={field} required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Business name
        <input name="businessName" defaultValue={person.businessName} className={field} required />
      </label>
      <div className="grid grid-cols-2 gap-4">
        <label className="flex flex-col gap-1 text-sm">
          City
          <input name="city" defaultValue={person.city} className={field} required />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Country
          <input name="country" defaultValue={person.country} className={field} required />
        </label>
      </div>
      {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      <button disabled={pending} className="rounded-full bg-foreground px-5 py-2 text-sm text-background disabled:opacity-50">
        {pending ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}
