"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  FOOD_CATALOGUE,
  SOLIDS_AMOUNTS,
  SOLIDS_AMOUNT_LABELS,
  SOLIDS_MEALS,
  SOLIDS_MEAL_LABELS,
  SOLIDS_REACTIONS,
  SOLIDS_REACTION_LABELS,
  SOLIDS_RESPONSES,
  SOLIDS_RESPONSE_LABELS,
  SOLIDS_TEXTURES,
  SOLIDS_TEXTURE_LABELS,
  foodName,
  frequentFoods,
  matchFoods,
  mealForTime,
  normalizeFood,
  readSolidsDetails,
  servingTip,
  type CatalogueFood,
  type SolidsDetails,
  type SolidsEntry,
  type SolidsReaction,
} from "@/lib/solids";
import { parseSgtDateTime, sgtDateTimeInput } from "@/lib/sick-mode-client";
import { ChildcareConfirmationDeclinedError, fetchWithChildcareConfirmation } from "@/lib/childcare-mode-client";

const FUTURE_LIMIT_MS = 2 * 60 * 1000;
const TOGGLE_CLASS = "hit-44 min-h-11 rounded-lg border border-border px-3 text-sm";
const SELECTED_CLASS = "bg-terracotta-dark text-on-accent";

export type SolidsFormState = {
  meal: string;
  foods: string[];
  dish: string;
  texture: string;
  amount: string;
  response: string;
  reactions: SolidsReaction[];
  notes: string;
  /** Kept from an imported childcare entry so an edit doesn't drop them. */
  servings?: number;
  source?: string;
  importText?: string;
};

type SingleChoiceKey = "meal" | "texture" | "amount" | "response";

/** Foods to save: the chosen ones, plus a food still typed in the box, plus foods named in the dish. */
export function finalizeSolidsFoods(foods: string[], pendingInput: string, dish: string): string[] {
  const result = [...foods];
  const typed = normalizeFood(pendingInput);
  if (typed && !result.includes(typed)) result.push(typed);
  for (const food of matchFoods(dish)) {
    if (!result.includes(food)) result.push(food);
  }
  return result;
}

/**
 * The details sent to the API. Cleared choices go as "" or [] so a PUT
 * (which replaces solids details whole) clears them.
 */
export function buildSolidsDetails(state: SolidsFormState): Record<string, unknown> {
  return {
    meal: state.meal,
    foods: state.foods,
    dish: state.dish.trim(),
    texture: state.texture,
    amount: state.amount,
    response: state.response,
    reactions: state.reactions,
    notes: state.notes.trim(),
    ...(state.servings !== undefined ? { servings: state.servings } : {}),
    ...(state.source ? { source: state.source } : {}),
    ...(state.importText !== undefined ? { importText: state.importText } : {}),
  };
}

function parseDetails(raw: unknown): SolidsDetails {
  if (typeof raw !== "string") return readSolidsDetails(raw);
  try {
    return readSolidsDetails(JSON.parse(raw));
  } catch {
    return readSolidsDetails(null);
  }
}

function initialState(details: SolidsDetails, startedAt: number): SolidsFormState {
  return {
    meal: details.meal ?? mealForTime(startedAt),
    foods: details.foods,
    dish: details.dish ?? "",
    texture: details.texture ?? "",
    amount: details.amount ?? "",
    response: details.response ?? "",
    reactions: details.reactions ?? [],
    notes: details.notes ?? "",
    servings: details.servings,
    source: details.source,
    importText: details.importText,
  };
}

/** Whole months of age today, or null without a usable birth date. */
function ageMonths(birth: string | number | null | undefined, now = new Date()): number | null {
  if (!birth) return null;
  const date = new Date(birth);
  if (!Number.isFinite(date.getTime())) return null;
  let months = (now.getFullYear() - date.getFullYear()) * 12 + now.getMonth() - date.getMonth();
  if (now.getDate() < date.getDate()) months -= 1;
  return Math.max(0, months);
}

/** Up to six catalogue foods matching the typed text, names starting with it first. */
function foodSuggestions(input: string, chosen: string[]): CatalogueFood[] {
  const query = input.trim().toLowerCase();
  if (!query) return [];
  const terms = (food: CatalogueFood) => [food.name, ...(food.aliases ?? [])].map((term) => term.toLowerCase());
  return FOOD_CATALOGUE
    .filter((food) => !chosen.includes(food.id) && terms(food).some((term) => term.includes(query)))
    .map((food) => ({ food, starts: terms(food).some((term) => term.startsWith(query)) }))
    .sort((a, b) => Number(b.starts) - Number(a.starts))
    .slice(0, 6)
    .map(({ food }) => food);
}

export default function SolidsLogModal({
  babyId,
  userId,
  activity,
  recentEntries,
  babyBirthDate,
  childcareOverride = false,
  onClose,
  onDelete,
  onSuccess,
}: {
  babyId: string;
  userId: string | null;
  activity?: { id: string; started_at: number; details: string | Record<string, unknown> | null } | null;
  recentEntries: SolidsEntry[];
  babyBirthDate?: string | number | null;
  childcareOverride?: boolean;
  onClose(): void;
  onDelete?(): void;
  onSuccess(saved: { id: string; type: "solids"; startedAt: number; details: Record<string, unknown> }): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // An edited entry keeps its meal; a new one follows the time until a meal is picked.
  const mealPicked = useRef(Boolean(activity));
  const [time, setTime] = useState(() => sgtDateTimeInput(activity?.started_at ?? Date.now()));
  const [state, setState] = useState<SolidsFormState>(() =>
    initialState(parseDetails(activity?.details), activity?.started_at ?? Date.now()),
  );
  const [foodInput, setFoodInput] = useState("");
  // Time is usually "now": show it as one line and open the picker only on request.
  const [editingTime, setEditingTime] = useState(false);
  // Optional details start open when an edited entry already uses them.
  const [moreOpen] = useState(() => {
    const details = parseDetails(activity?.details);
    return Boolean(details.dish || details.texture || details.amount || details.reactions?.length || details.notes);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const often = useMemo(() => frequentFoods(recentEntries, 8), [recentEntries]);
  const oftenToShow = often.filter((food) => !state.foods.includes(food));
  const suggestions = foodSuggestions(foodInput, state.foods);
  const startedAt = parseSgtDateTime(time);
  const timeInvalid = startedAt == null || startedAt > Date.now() + FUTURE_LIMIT_MS;
  const hasFood = state.foods.length > 0 || state.dish.trim() !== "" || foodInput.trim() !== "";
  const tip = state.texture === "finger" ? servingTip(ageMonths(babyBirthDate)) : null;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!mealPicked.current && startedAt != null) {
      setState((current) => ({ ...current, meal: mealForTime(startedAt) }));
    }
  }, [startedAt]);

  const update = <K extends keyof SolidsFormState>(key: K, value: SolidsFormState[K]) => {
    setState((current) => ({ ...current, [key]: value }));
  };

  const addFood = (value: string) => {
    const food = normalizeFood(value);
    if (food && !state.foods.includes(food)) update("foods", [...state.foods, food]);
    setFoodInput("");
  };

  const addDishFoods = () => {
    const missing = matchFoods(state.dish).filter((food) => !state.foods.includes(food));
    if (missing.length) update("foods", [...state.foods, ...missing]);
  };

  const pickChoice = (key: SingleChoiceKey, value: string) => {
    if (key === "meal") {
      mealPicked.current = true;
      update("meal", value);
      return;
    }
    // Optional choices clear when tapped again.
    update(key, state[key] === value ? "" : value);
  };

  const toggleReaction = (reaction: SolidsReaction) => {
    update(
      "reactions",
      state.reactions.includes(reaction)
        ? state.reactions.filter((item) => item !== reaction)
        : [...state.reactions, reaction],
    );
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || timeInvalid || !hasFood || startedAt == null) return;
    setBusy(true);
    setError("");
    const details = buildSolidsDetails({ ...state, foods: finalizeSolidsFoods(state.foods, foodInput, state.dish) });
    try {
      const response = await fetchWithChildcareConfirmation(
        "/api/activities",
        {
          method: activity ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(activity ? { id: activity.id } : { userId }),
            babyId,
            type: "solids",
            startedAt,
            details,
            ...(!activity && childcareOverride ? { childcareOverride: true } : {}),
          }),
        },
        () => window.confirm("This child is currently checked in to childcare. Add this activity anyway?"),
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to save solids");
      onSuccess({ id: activity?.id ?? String(data.id ?? ""), type: "solids", startedAt, details });
    } catch (caught) {
      if (caught instanceof ChildcareConfirmationDeclinedError) return;
      setError(caught instanceof Error ? caught.message : "Could not save solids. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const choiceGroup = (
    label: string,
    key: SingleChoiceKey,
    values: readonly string[],
    labels: Record<string, string>,
  ) => (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={state[key] === value}
            onClick={() => pickChoice(key, value)}
            className={`${TOGGLE_CLASS} ${state[key] === value ? SELECTED_CLASS : "bg-surface"}`}
          >
            {labels[value]}
          </button>
        ))}
      </div>
    </fieldset>
  );

  return (
    <dialog
      ref={dialog}
      aria-labelledby="solids-log-title"
      data-solids-form
      className="baby-care-dialog m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-warm-brown shadow-xl"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 id="solids-log-title" className="text-lg font-semibold">
          {activity ? "Edit solids" : "Log solids"}
        </h2>
        <button
          type="button"
          aria-label="Close solids log"
          onClick={onClose}
          className="hit-44 flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-surface-muted"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>

      <form onSubmit={save} className="space-y-4 p-4">
        {editingTime || timeInvalid ? (
          <>
            <label className="block text-sm font-medium">
              Time (Singapore)
              <input
                type="datetime-local"
                step="60"
                value={time}
                onChange={(event) => setTime(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-lg border border-border bg-surface px-3"
              />
            </label>
            {timeInvalid && (
              <p role="alert" className="text-xs text-danger">
                Choose a valid time no more than 2 minutes in the future.
              </p>
            )}
          </>
        ) : (
          <div className="flex min-h-11 items-center justify-between text-sm">
            <span className="text-muted">
              {activity ? "Time" : "Now"} <span className="tabular-nums text-warm-brown">{time.slice(11, 16)}</span>
              {activity && <span className="text-muted"> · {time.slice(8, 10)}/{time.slice(5, 7)}</span>}
            </span>
            <button type="button" onClick={() => setEditingTime(true)} className="hit-44 min-h-11 px-2 font-medium text-accent-strong">
              Change time
            </button>
          </div>
        )}

        {choiceGroup("Meal", "meal", SOLIDS_MEALS, SOLIDS_MEAL_LABELS)}

        <section>
          <p className="mb-2 text-sm font-medium">Foods</p>
          {oftenToShow.length > 0 && (
            <>
              <p className="text-xs text-muted">Often</p>
              <div className="mb-2 mt-1 flex flex-wrap gap-2">
                {oftenToShow.map((food) => (
                  <button key={food} type="button" onClick={() => addFood(food)} className={TOGGLE_CLASS}>
                    {foodName(food)}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="flex gap-2">
            <input
              aria-label="Add a food"
              placeholder="Type a food"
              value={foodInput}
              onChange={(event) => setFoodInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === ",") {
                  event.preventDefault();
                  addFood(foodInput);
                }
              }}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm"
            />
            <button type="button" onClick={() => addFood(foodInput)} className={TOGGLE_CLASS}>
              Add
            </button>
          </div>
          {suggestions.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-2">
              {suggestions.map((food) => (
                <button key={food.id} type="button" onClick={() => addFood(food.id)} className={TOGGLE_CLASS}>
                  {food.name}
                </button>
              ))}
            </div>
          )}
          {state.foods.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {state.foods.map((food) => (
                <button
                  key={food}
                  type="button"
                  aria-label={`Remove ${foodName(food)}`}
                  onClick={() => update("foods", state.foods.filter((item) => item !== food))}
                  className={`${TOGGLE_CLASS} ${SELECTED_CLASS}`}
                >
                  {foodName(food)} ×
                </button>
              ))}
            </div>
          )}
        </section>

        {choiceGroup("How it went", "response", SOLIDS_RESPONSES, SOLIDS_RESPONSE_LABELS)}

        <details open={moreOpen} className="group">
          <summary className="hit-44 flex min-h-11 cursor-pointer list-none items-center text-sm font-medium text-accent-strong">
            More details
            <span className="ml-1 text-muted">dish, texture, amount, reaction, note</span>
          </summary>
          <div className="mt-2 space-y-4">
            <label className="block text-sm font-medium">
              Dish (optional)
              <input
                value={state.dish}
                onChange={(event) => update("dish", event.target.value)}
                onBlur={addDishFoods}
                placeholder="e.g. broccoli and pork porridge"
                className="mt-2 min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
              />
            </label>

            {choiceGroup("Texture", "texture", SOLIDS_TEXTURES, SOLIDS_TEXTURE_LABELS)}
            {tip && <p className="-mt-2 text-xs text-muted">{tip}</p>}
            {choiceGroup("How much", "amount", SOLIDS_AMOUNTS, SOLIDS_AMOUNT_LABELS)}

            <fieldset>
              <legend className="mb-2 text-sm font-medium">Reaction</legend>
              <div className="flex flex-wrap gap-2">
                {SOLIDS_REACTIONS.map((reaction) => (
                  <button
                    key={reaction}
                    type="button"
                    aria-pressed={state.reactions.includes(reaction)}
                    onClick={() => toggleReaction(reaction)}
                    className={`${TOGGLE_CLASS} ${state.reactions.includes(reaction) ? SELECTED_CLASS : "bg-surface"}`}
                  >
                    {SOLIDS_REACTION_LABELS[reaction]}
                  </button>
                ))}
              </div>
            </fieldset>
            {state.reactions.includes("swelling") && (
              <p role="alert" className="text-sm font-medium text-danger">
                Swelling of the lips, face or tongue, or trouble breathing: call 995 now.
              </p>
            )}

            <label className="block text-sm font-medium">
              Note
              <textarea
                maxLength={500}
                value={state.notes}
                onChange={(event) => update("notes", event.target.value)}
                className="mt-2 min-h-20 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
              />
            </label>
          </div>
        </details>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="sticky bottom-0 -mx-4 bg-surface px-4 py-2">
          <button
            type="submit"
            disabled={busy || timeInvalid || !hasFood}
            className="min-h-11 w-full rounded-lg bg-terracotta-dark px-4 py-3 text-sm font-semibold text-on-accent disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save solids"}
          </button>
        </div>
        <div className="-mt-2 flex justify-between">
          <button type="button" onClick={onClose} className="hit-44 min-h-11 px-3 text-sm">
            Cancel
          </button>
          {onDelete && (
            <button type="button" onClick={onDelete} className="hit-44 min-h-11 px-3 text-sm text-danger">
              Delete
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
