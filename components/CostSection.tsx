import { CostRefresh } from "@/components/CostRefresh";
import { formatUsd, type CallCost, type CostLine } from "@/lib/costs";

function Amount({ line }: { line: CostLine }) {
  if (line.state === "untracked") return <span className="text-zinc-500">not tracked</span>;
  if (line.state === "waiting") return <span className="text-zinc-500">on its way</span>;
  if (line.usd === null) return <span className="text-zinc-500">–</span>;
  return (
    <>
      <span className="font-medium tabular-nums">{formatUsd(line.usd, 3)}</span>
      {line.state === "estimate" && <span className="block text-xs text-zinc-500">estimate</span>}
    </>
  );
}

export function CostSection({ cost }: { cost: CallCost }) {
  const { total } = cost;
  const left = [...total.missing, ...(total.waiting ? ["Voice"] : [])];
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">What this call cost</h2>
      <dl className="rounded-lg border text-sm">
        {cost.lines.map((l) => (
          <div key={l.part} className="flex items-start justify-between gap-4 border-b p-3">
            <dt className="min-w-0">
              <span className="font-medium">{l.label}</span>
              <span className="mt-0.5 block text-xs text-zinc-500">{l.note}</span>
            </dt>
            <dd className="shrink-0 text-right">
              <Amount line={l} />
            </dd>
          </div>
        ))}
        <div className="flex items-start justify-between gap-4 p-3">
          <dt className="min-w-0">
            <span className="font-semibold">Total</span>
            {left.length > 0 && total.usd !== null && (
              <span className="mt-0.5 block text-xs text-zinc-500">Does not include: {left.join(", ").toLowerCase()}.</span>
            )}
          </dt>
          <dd className="shrink-0 text-right">
            {total.usd === null ? (
              <span className="text-zinc-500">{total.waiting ? "on its way" : total.missing.length ? "not tracked" : "–"}</span>
            ) : (
              <>
                <span className="text-lg font-semibold tabular-nums">{formatUsd(total.usd, 3)}</span>
                {total.estimate && <span className="block text-xs text-zinc-500">estimate</span>}
              </>
            )}
          </dd>
        </div>
      </dl>
      {cost.pending && <CostRefresh />}
    </section>
  );
}
