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
type FoodFilter = "Tried" | "Not yet";

const shortDateFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", day: "numeric", month: "short" });
const goalDateFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", day: "numeric", month: "short" });

function shortDate(timestamp: number | null): string {
  return timestamp == null ? "" : shortDateFormatter.format(new Date(timestamp));
}

function firstBirthday(birthDate: string): Date | null {
  const birthday = new Date(birthDate);
  if (!Number.isFinite(birthday.getTime())) return null;
  birthday.setFullYear(birthday.getFullYear() + 1);
  return birthday;
}

function times(count: number): string {
  return `${count} ${count === 1 ? "time" : "times"}`;
}

/** "22 of 100 · about 4 new a week to reach 100 by 28 Mar", or just "22 foods tried" once the goal no longer applies. */
export function foodGoalLine(triedCount: number, birthDate: string | null | undefined, now: number): string {
  const tried = `${triedCount} ${triedCount === 1 ? "food" : "foods"} tried`;
  const birthday = birthDate ? firstBirthday(birthDate) : null;
  if (!birthday || birthday.getTime() <= now || triedCount >= FOOD_GOAL) return tried;
  const toGo = FOOD_GOAL - triedCount;
  const weeksLeft = Math.max(1, Math.ceil((birthday.getTime() - now) / WEEK_MS));
  return `${triedCount} of ${FOOD_GOAL} · about ${Math.ceil(toGo / weeksLeft)} new a week to reach ${FOOD_GOAL} by ${goalDateFormatter.format(birthday)}`;
}

function TabButton({ selected, onClick, children }: { selected: boolean; onClick(): void; children: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`glance-card-title hit-44 min-h-11 ${selected ? "text-accent-strong" : "font-normal text-muted"}`}
    >
      {children}
    </button>
  );
}

function triedDetail(food: FoodProgress): string {
  const parts = [`${FOOD_STAGE_LABELS[food.stage]} · ${times(food.offers)}`];
  if (food.refusals > 0) parts.push(`refused ${food.refusals}, offer again`);
  return parts.join(" · ");
}

function TriedFoods({ foods }: { foods: FoodProgress[] }) {
  const groups = FOOD_GROUPS
    .map((group) => ({ group, rows: foods.filter((food) => food.group === group && food.offers > 0) }))
    .filter(({ rows }) => rows.length > 0);
  if (!groups.length) return <p className="mt-4 text-sm text-muted">No foods logged yet.</p>;
  return (
    <>
      {groups.map(({ group, rows }) => (
        <section key={group} className="mt-4">
          <h3 className="text-sm font-semibold text-muted">{FOOD_GROUP_LABELS[group]}</h3>
          <ul>
            {rows.map((food) => (
              <li key={food.id} className="flex min-h-10 items-baseline justify-between gap-3 py-1">
                <span className="text-base text-warm-brown">{food.name}</span>
                <span className={`text-right text-sm tabular-nums ${food.reactions > 0 ? "text-danger" : "text-muted"}`}>
                  {food.reactions > 0 ? `Reaction · ${times(food.offers)}` : triedDetail(food)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Untried foods as one scannable line per group, to pick the next new food from. */
function NotYetFoods({ foods }: { foods: FoodProgress[] }) {
  const groups = FOOD_GROUPS
    .map((group) => ({ group, names: foods.filter((food) => food.group === group && food.offers === 0).map((food) => food.name) }))
    .filter(({ names }) => names.length > 0);
  if (!groups.length) return <p className="mt-4 text-sm text-muted">Every listed food has been tried.</p>;
  return (
    <>
      {groups.map(({ group, names }) => (
        <section key={group} className="mt-4">
          <h3 className="text-sm font-semibold text-muted">{FOOD_GROUP_LABELS[group]}</h3>
          <p className="mt-1 text-base leading-relaxed text-warm-brown">{names.join(", ")}</p>
        </section>
      ))}
    </>
  );
}

export function SolidsAllergenRows({ entries, now }: { entries: SolidsEntry[]; now: number }) {
  const allergens = allergenProgress(entries, now);
  const introduced = allergens.filter((item) => item.exposures > 0);
  const notYet = allergens.filter((item) => item.exposures === 0).map((item) => item.label);
  return (
    <div className="mt-3">
      {introduced.length > 0 && (
        <ul>
          {introduced.map((item) => (
            <li key={item.allergen} className="flex min-h-10 items-baseline justify-between gap-3 py-1">
              <span className="text-base text-warm-brown">{item.label}</span>
              <span
                className={`text-right text-sm tabular-nums ${item.reaction ? "text-danger" : item.keepInDue ? "text-accent-strong" : "text-muted"}`}
              >
                {item.reaction
                  ? "Reaction logged"
                  : `${times(item.exposures)} · last ${shortDate(item.lastAt)}${item.keepInDue ? " · keep it in" : ""}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {notYet.length > 0 && (
        <p className="mt-4 text-sm text-muted">
          Not yet: <span className="text-warm-brown">{notYet.join(", ").toLowerCase()}</span>
        </p>
      )}
    </div>
  );
}

/** The food list: foods tried, ideas for new ones, and the allergen tracker. */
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
      <div className="sticky top-0 z-10 bg-surface px-4 pt-3">
        <div className="flex items-center justify-between">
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
        <p className="text-sm text-muted">{foodGoalLine(triedCount, birthDate, now)}</p>
        <div role="tablist" aria-label="Food lists" className="mt-1 flex gap-5 pb-1">
          <TabButton selected={tab === "Foods" && filter === "Tried"} onClick={() => { setTab("Foods"); setFilter("Tried"); }}>
            Tried
          </TabButton>
          <TabButton selected={tab === "Foods" && filter === "Not yet"} onClick={() => { setTab("Foods"); setFilter("Not yet"); }}>
            Not yet
          </TabButton>
          <TabButton selected={tab === "Allergens"} onClick={() => setTab("Allergens")}>
            Allergens
          </TabButton>
        </div>
      </div>

      <div className="px-4 pb-5">
        {tab === "Allergens" ? (
          <SolidsAllergenRows entries={entries} now={now} />
        ) : filter === "Tried" ? (
          <TriedFoods foods={foods} />
        ) : (
          <NotYetFoods foods={foods} />
        )}
      </div>
    </dialog>
  );
}
