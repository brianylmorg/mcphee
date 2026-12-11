import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SolidsDayPanel, { solidsNudge } from "./SolidsDayPanel";
import type { SolidsEntry } from "@/lib/solids";

const sgt = (iso: string) => Date.parse(iso + "+08:00");
const base = {
  dayStart: sgt("2026-12-11T00:00:00"),
  isToday: true,
  now: sgt("2026-12-11T18:00:00"),
  onLog: () => undefined,
  onEdit: () => undefined,
  onOpenFoods: () => undefined,
};

test("an empty day leads with foods tried and offers logging in one line", () => {
  const earlier: SolidsEntry[] = [{ id: "x", startedAt: sgt("2026-12-09T08:00:00"), details: { meal: "breakfast", foods: ["apple", "oats"] } }];
  const html = renderToStaticMarkup(createElement(SolidsDayPanel, { ...base, entries: earlier }));
  assert.match(html, /aria-label="Open food list, 2 foods tried"/);
  assert.match(html, /Nothing logged yet today/);
  assert.match(html, /Log solids/);
  assert.match(html, /New this week<\/p><p[^>]*>2</);
});

test("a day lists meals time-first and marks new foods", () => {
  const entries: SolidsEntry[] = [
    { id: "old", startedAt: sgt("2026-12-10T08:00:00"), details: { meal: "breakfast", foods: ["banana"] } },
    { id: "a", startedAt: sgt("2026-12-11T08:15:00"), details: { meal: "breakfast", foods: ["banana"], servings: 0.25 } },
    { id: "b", startedAt: sgt("2026-12-11T11:00:00"), details: { meal: "lunch", foods: ["egg"], dish: "egg porridge" } },
  ];
  const html = renderToStaticMarkup(createElement(SolidsDayPanel, { ...base, entries }));
  assert.match(html, /08:15<\/span><span[^>]*>Breakfast/);
  assert.match(html, /egg porridge<span[^>]*> · new egg<\/span>/);
  assert.match(html, /¼ serving/);
  assert.match(html, /Iron-rich at 1 of 2 meals · aim for 2/);
  assert.doesNotMatch(html, /Banana<span[^>]*> · new/);
});

test("the nudge shows at most one thing, allergens first", () => {
  assert.equal(solidsNudge({ keepIn: ["Egg", "Fish"], isToday: true, mealCount: 1, ironMeals: 0 }), "Keep egg and fish in this week");
  assert.equal(solidsNudge({ keepIn: [], isToday: true, mealCount: 3, ironMeals: 2 }), null);
  assert.equal(solidsNudge({ keepIn: [], isToday: false, mealCount: 3, ironMeals: 0 }), null);
  assert.equal(solidsNudge({ keepIn: [], isToday: true, mealCount: 0, ironMeals: 0 }), null);
});
