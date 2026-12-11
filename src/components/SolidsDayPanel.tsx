"use client";

import { ALLERGENS, allergenProgress, foodProgress, solidsDaySummary, solidsDisplay, type SolidsEntry } from "@/lib/solids";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const IRON_MEALS_A_DAY = 2;

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** The Solids tab of the milk card: one SGT day of meals plus running totals. */
export default function SolidsDayPanel({
  entries,
  dayStart,
  isToday,
  now,
  onLog,
  onEdit,
  onOpenFoods,
}: {
  /** null while loading. */
  entries: SolidsEntry[] | null;
  dayStart: number;
  isToday: boolean;
  now: number;
  onLog(): void;
  onEdit(entryId: string): void;
  onOpenFoods(): void;
}) {
  if (entries === null) {
    return <p className="py-8 text-center text-sm text-muted">Loading solids…</p>;
  }

  const day = solidsDaySummary(entries, dayStart);
  const tried = foodProgress(entries).filter((food) => food.offers > 0);
  const newThisWeek = tried.filter((food) => food.firstAt != null && food.firstAt >= now - WEEK_MS).length;
  const allergens = allergenProgress(entries, now);
  const introducedAllergens = allergens.filter((item) => item.exposures > 0).length;
  const keepIn = allergens.filter((item) => item.keepInDue).map((item) => item.label);
  const mealCount = day.entries.length;

  return (
    <div>
      <div className="mt-2 flex items-end justify-between gap-4">
        <div className="flex items-baseline gap-2">
          <span className="glance-primary-value text-warm-brown">{mealCount}</span>
          <span className="glance-value-unit text-warm-brown-light">{mealCount === 1 ? "meal" : "meals"}</span>
        </div>
        <button type="button" onClick={onOpenFoods} className="border-l border-border pl-4 text-right">
          <span className="block text-sm text-muted">Foods tried</span>
          <span className="font-display text-xl tabular-nums text-warm-brown">{tried.length}</span>
          {newThisWeek > 0 && <span className="block text-xs text-muted">+{newThisWeek} this week</span>}
        </button>
      </div>

      {mealCount === 0 ? (
        <div className="py-5 text-center">
          <p className="text-sm text-muted">No solids logged</p>
          <button type="button" onClick={onLog} className="hit-44 mt-1 min-h-11 px-3 text-sm font-medium text-accent-strong">
            Log solids
          </button>
        </div>
      ) : (
        <>
          <ul className="mt-2">
            {day.entries.map((entry) => {
              const display = solidsDisplay(entry.details);
              const hasNewFood = entry.details.foods.some((food) => day.newFoods.includes(food));
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => onEdit(entry.id)}
                    className="flex min-h-11 w-full items-center gap-2 py-1.5 text-left"
                  >
                    <span className="shrink-0 text-sm font-medium">{display.title.replace(/^Solids · /, "")}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted">
                      {timeFormatter.format(new Date(entry.startedAt))}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted">
                      {display.subcategory}
                      {hasNewFood && <span className="ml-1 font-medium text-accent-strong">New</span>}
                    </span>
                    <span className="shrink-0 text-sm tabular-nums">{display.quantity}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 space-y-0.5 text-xs text-muted">
            <p>
              Iron-rich: {day.ironMeals} of {mealCount} {mealCount === 1 ? "meal" : "meals"}
              {isToday && day.ironMeals < IRON_MEALS_A_DAY && <span> · aim for {IRON_MEALS_A_DAY} a day</span>}
            </p>
            <p>
              Allergens: {introducedAllergens} of {ALLERGENS.length} introduced
            </p>
            {keepIn.length > 0 && <p>Keep in: {keepIn.join(", ")}</p>}
          </div>
          <button type="button" onClick={onLog} className="hit-44 mt-1 min-h-11 text-sm font-medium text-accent-strong">
            Log solids
          </button>
        </>
      )}
    </div>
  );
}
