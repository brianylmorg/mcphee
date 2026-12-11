"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  FOOD_GROUPS,
  FOOD_GROUP_LABELS,
  FOOD_STAGE_LABELS,
  allergenProgress,
  foodProgress,
  type FoodProgress,
  type SolidsEntry,
} from "@/lib/solids";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FOOD_GOAL = 100;

type SheetTab = "Foods" | "Allergens";
type FoodFilter = "Tried" | "Not yet" | "All";

const shortDateFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", day: "numeric", month: "short" });
const longDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function shortDate(timestamp: number | null): string {
  return timestamp == null ? "" : shortDateFormatter.format(new Date(timestamp));
}

function firstBirthday(birthDate: string): Date | null {
  const birthday = new Date(birthDate);
  if (!Number.isFinite(birthday.getTime())) return null;
  birthday.setFullYear(birthday.getFullYear() + 1);
  return birthday;
}

/** "Goal: 100 foods by 28 Mar 2027 · 79 to go · about 6 a week", or null once it no longer applies. */
export function foodGoalLine(triedCount: number, birthDate: string | null | undefined, now: number): string | null {
  const birthday = birthDate ? firstBirthday(birthDate) : null;
  if (!birthday || birthday.getTime() <= now || triedCount >= FOOD_GOAL) return null;
  const toGo = FOOD_GOAL - triedCount;
  const weeksLeft = Math.max(1, Math.ceil((birthday.getTime() - now) / WEEK_MS));
  return `Goal: ${FOOD_GOAL} foods by ${longDateFormatter.format(birthday)} · ${toGo} to go · about ${Math.ceil(toGo / weeksLeft)} a week`;
}

function matchesFilter(food: FoodProgress, filter: FoodFilter): boolean {
  if (filter === "Tried") return food.offers > 0;
  if (filter === "Not yet") return food.offers === 0;
  return true;
}

function TabButton({ selected, onClick, children }: { selected: boolean; onClick(): void; children: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`hit-44 min-h-11 pb-1 ${selected ? "glance-card-title text-accent-strong" : "text-sm text-muted"}`}
    >
      {children}
    </button>
  );
}

function FoodRow({ food }: { food: FoodProgress }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <p>
          {food.name} <span className="text-xs text-muted">{FOOD_STAGE_LABELS[food.stage]}</span>
        </p>
        {food.refusals > 0 && <p className="text-xs text-accent-strong">Refused {food.refusals} · offer again</p>}
        {food.reactions > 0 && <p className="text-xs text-danger">Reaction</p>}
      </div>
      {food.offers > 0 && (
        <div className="shrink-0 text-right text-xs tabular-nums text-muted">
          <p>×{food.offers}</p>
          <p>{shortDate(food.lastAt)}</p>
        </div>
      )}
    </li>
  );
}

export function SolidsAllergenRows({ entries, now }: { entries: SolidsEntry[]; now: number }) {
  return (
    <ul className="mt-2">
      {allergenProgress(entries, now).map((item) => (
        <li key={item.allergen} className="py-2.5">
          <p className="font-medium">{item.label}</p>
          <p className="text-xs tabular-nums text-muted">
            {item.firstAt == null
              ? "Not yet"
              : `First ${shortDate(item.firstAt)} · last ${shortDate(item.lastAt)} · ${item.exposures} ${item.exposures === 1 ? "time" : "times"}`}
          </p>
          {item.keepInDue && <p className="text-xs text-accent-strong">Keep it in: offer again this week</p>}
          {item.reaction && <p className="text-xs text-danger">Reaction logged</p>}
        </li>
      ))}
    </ul>
  );
}

/** The food list: every food with its stage, plus the allergen tracker. */
export default function SolidsFoodsSheet({
  entries,
  now,
  birthDate,
  onClose,
}: {
  entries: SolidsEntry[];
  now: number;
  birthDate?: string | null;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<SheetTab>("Foods");
  const [filter, setFilter] = useState<FoodFilter>("Tried");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const foods = foodProgress(entries);
  const triedCount = foods.filter((food) => food.offers > 0).length;
  const goal = foodGoalLine(triedCount, birthDate, now);
  const groups = FOOD_GROUPS
    .map((group) => ({ group, rows: foods.filter((food) => food.group === group && matchesFilter(food, filter)) }))
    .filter(({ rows }) => rows.length > 0);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="solids-foods-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className="baby-care-dialog m-auto max-h-[90dvh] w-[calc(100%_-_1rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-warm-brown shadow-xl"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-surface px-4 py-3">
        <h2 id="solids-foods-title" className="text-lg font-semibold">
          Foods
        </h2>
        <button
          type="button"
          aria-label="Close foods"
          onClick={onClose}
          className="hit-44 flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-surface-muted"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>

      <div className="p-4">
        <div role="tablist" aria-label="Food lists" className="flex gap-5">
          <TabButton selected={tab === "Foods"} onClick={() => setTab("Foods")}>Foods</TabButton>
          <TabButton selected={tab === "Allergens"} onClick={() => setTab("Allergens")}>Allergens</TabButton>
        </div>

        {tab === "Allergens" ? (
          <SolidsAllergenRows entries={entries} now={now} />
        ) : (
          <>
            <h3 className="mt-3 font-medium tabular-nums">
              {triedCount} {triedCount === 1 ? "food" : "foods"} tried
            </h3>
            {goal && <p className="mt-1 text-xs text-muted">{goal}</p>}

            <div role="tablist" aria-label="Food filter" className="mt-3 flex gap-4">
              {(["Tried", "Not yet", "All"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={filter === value}
                  onClick={() => setFilter(value)}
                  className={`hit-44 min-h-11 text-sm ${filter === value ? "font-semibold text-accent-strong" : "text-muted"}`}
                >
                  {value}
                </button>
              ))}
            </div>

            {groups.length === 0 && <p className="mt-4 text-sm text-muted">Nothing here yet.</p>}
            {groups.map(({ group, rows }) => (
              <section key={group} className="mt-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{FOOD_GROUP_LABELS[group]}</h4>
                <ul className="mt-1">
                  {rows.map((food) => (
                    <FoodRow key={food.id} food={food} />
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </dialog>
  );
}
