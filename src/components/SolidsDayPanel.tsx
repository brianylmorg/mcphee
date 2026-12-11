"use client";

import { ChevronRight } from "lucide-react";
import {
  SOLIDS_MEAL_LABELS,
  allergenProgress,
  foodName,
  foodProgress,
  mealForTime,
  solidsDaySummary,
  solidsDisplay,
  type SolidsEntry,
} from "@/lib/solids";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const IRON_MEALS_A_DAY = 2;

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * At most one nudge, in priority order: an allergen to keep in the diet,
 * then iron-rich meals today. Null when there's nothing worth saying.
 */
export function solidsNudge({
  keepIn,
  isToday,
  mealCount,
  ironMeals,
}: {
  keepIn: string[];
  isToday: boolean;
  mealCount: number;
  ironMeals: number;
}): string | null {
  if (keepIn.length) return `Keep ${joinNames(keepIn.map((name) => name.toLowerCase()))} in this week`;
  if (isToday && mealCount > 0 && ironMeals < IRON_MEALS_A_DAY) {
    return `Iron-rich at ${ironMeals} of ${mealCount} ${mealCount === 1 ? "meal" : "meals"} · aim for ${IRON_MEALS_A_DAY}`;
  }
  return null;
}

/** The Solids tab of the milk card: food variety first, then the day's meals. */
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
    return <p className="mt-2 py-6 text-sm text-muted">Loading solids…</p>;
  }

  const day = solidsDaySummary(entries, dayStart);
  const tried = foodProgress(entries).filter((food) => food.offers > 0);
  const newThisWeek = tried.filter((food) => food.firstAt != null && food.firstAt >= now - WEEK_MS).length;
  const keepIn = allergenProgress(entries, now).filter((item) => item.keepInDue).map((item) => item.label);
  const nudge = solidsNudge({ keepIn, isToday, mealCount: day.entries.length, ironMeals: day.ironMeals });

  return (
    <div>
      <div className="mt-2 flex items-end justify-between gap-4">
        <button
          type="button"
          onClick={onOpenFoods}
          aria-label={`Open food list, ${tried.length} foods tried`}
          className="flex min-h-11 items-baseline gap-2 text-left"
        >
          <span className="glance-primary-value text-warm-brown">{tried.length}</span>
          <span className="glance-value-unit text-warm-brown-light">{tried.length === 1 ? "food tried" : "foods tried"}</span>
          <ChevronRight aria-hidden="true" className="h-4 w-4 self-center text-accent-strong" />
        </button>
        <div className="border-l border-border pl-4 text-right">
          <p className="text-sm text-muted">New this week</p>
          <p className="font-display text-xl tabular-nums text-warm-brown">{newThisWeek}</p>
        </div>
      </div>

      {day.entries.length === 0 ? (
        <button
          type="button"
          onClick={onLog}
          className="mt-2 flex min-h-11 w-full items-center text-left text-sm text-muted"
        >
          {isToday ? "Nothing logged yet today" : "Nothing logged this day"}
          <span className="ml-auto font-medium text-accent-strong">Log solids</span>
        </button>
      ) : (
        <ul className="mt-2">
          {day.entries.map((entry) => {
            const display = solidsDisplay(entry.details);
            const meal = entry.details.meal ?? mealForTime(entry.startedAt);
            const newFoods = entry.details.foods.filter((food) => day.newFoods.includes(food));
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onEdit(entry.id)}
                  aria-label={`Edit ${SOLIDS_MEAL_LABELS[meal].toLowerCase()} at ${timeFormatter.format(new Date(entry.startedAt))}`}
                  className="flex min-h-11 w-full items-baseline gap-3 text-left"
                >
                  <span className="shrink-0 text-sm tabular-nums text-muted">
                    {timeFormatter.format(new Date(entry.startedAt))}
                  </span>
                  <span className="w-[4.5rem] shrink-0 text-sm font-medium text-warm-brown">{SOLIDS_MEAL_LABELS[meal]}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-warm-brown">
                    {display.subcategory || "Food not named"}
                    {newFoods.length > 0 && (
                      <span className="text-accent-strong"> · new {newFoods.map(foodName).join(", ").toLowerCase()}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-muted">{display.quantity}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {nudge && <p className="mt-1 text-sm text-muted">{nudge}</p>}
    </div>
  );
}
