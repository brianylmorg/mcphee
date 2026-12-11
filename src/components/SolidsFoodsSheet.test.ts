import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SolidsFoodsSheet, { SolidsAllergenRows, foodGoalLine } from "./SolidsFoodsSheet";
import type { SolidsEntry } from "@/lib/solids";

const now = Date.parse("2026-12-11T12:00:00+08:00");
const DAY = 86_400_000;
const entries: SolidsEntry[] = [{ id: "a", startedAt: now - 9 * DAY, details: { foods: ["banana", "egg"] } }];

test("food sheet shows the goal line and tried foods one line each", () => {
  const html = renderToStaticMarkup(createElement(SolidsFoodsSheet, { entries, now, birthDate: "2026-03-28", onClose: () => undefined }));
  assert.match(html, /2 of 100 · about 7 new a week to reach 100 by 28 Mar/);
  assert.match(html, /Banana<\/span><span[^>]*>Tasted · 1 time<\/span>/);
  assert.doesNotMatch(html, /tracking-/);
});

test("goal line falls back to a plain count after the first birthday", () => {
  assert.equal(foodGoalLine(22, "2025-01-01", now), "22 foods tried");
  assert.equal(foodGoalLine(1, null, now), "1 food tried");
});

test("allergens list introduced ones with keep-in, and the rest on one line", () => {
  const html = renderToStaticMarkup(createElement(SolidsAllergenRows, { entries, now }));
  assert.match(html, /Egg<\/span><span[^>]*>1 time · last 2 Dec · keep it in/);
  assert.match(html, /Not yet: <span[^>]*>peanut, dairy, wheat, soy, fish, shellfish, sesame, tree nuts/);
  const reacted: SolidsEntry[] = [{ id: "r", startedAt: now, details: { foods: ["egg"], reactions: ["rash"] } }];
  assert.match(renderToStaticMarkup(createElement(SolidsAllergenRows, { entries: reacted, now })), /Reaction logged/);
});
