import { NIGHT_SLOT_LABELS, nightPlanLadder, type NightPlan } from "@/lib/night-plan";

export function NightPlanSummary({ plan }: { plan: NightPlan }) {
  let headline: string;
  const active = plan.activeSlot && plan.slots[plan.activeSlot];
  const label = plan.activeSlot === "evening" ? "evening" : plan.activeSlot ? NIGHT_SLOT_LABELS[plan.activeSlot] : "";
  if (plan.status === "paused") headline = `Paused: ${plan.reason}. Feed on demand.`;
  else if (plan.status === "not-enough-data") headline = "Needs 4 logged nights.";
  else if (!plan.activeSlot) headline = "All night feeds gone.";
  else if (active?.mode === "unknown") headline = `Log bottle amounts to size the ${label} bottle.`;
  else if (active?.mode === "locked") headline = "Weigh him to start on the 01:00 bottle.";
  else if (active?.mode === "settle-first") headline = `Dropping the ${label} bottle.`;
  else headline = `Shrinking the ${label} bottle.`;
  const rows = nightPlanLadder(plan);
  return <div className="mb-4 text-xs text-muted tabular-nums">
    <h3 className="text-sm font-semibold text-warm-brown">Night plan</h3>
    <p className="mt-1">{headline}{plan.status === "ready" && plan.activeSlot ? " Always feed him if he will not settle." : ""}</p>
    {rows.length ? <dl className="mt-1">
      {rows.map((row) => <div key={row.slot} className="flex gap-3 py-2">
        <dt className="w-[3.25rem] flex-none font-semibold text-warm-brown">{row.label}</dt>
        <dd className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className={row.next.length || row.now !== "Gone" ? "font-semibold text-warm-brown" : undefined}>{row.now}</span>
            {row.next.map((step) => <span key={step} className="contents"><span aria-hidden="true" className="opacity-50">›</span><span className="opacity-60">{step}</span></span>)}
          </p>
          <p className="mt-0.5 text-[11px]">{row.note}</p>
        </dd>
      </div>)}
    </dl> : null}
    {plan.status === "ready" ? <p className="mt-1 text-[11px]">From your logged night bottles. Each step is one 30 ml scoop, held for 2 nights. A bigger night holds the step.</p> : null}
  </div>;
}
