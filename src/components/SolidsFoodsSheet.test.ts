import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SolidsFoodsSheet, { SolidsAllergenRows } from "./SolidsFoodsSheet";
import type { SolidsEntry } from "@/lib/solids";

const now = Date.parse("2026-12-11T12:00:00+08:00");
const entries = [{ id: "a", startedAt: Date.parse("2026-12-02T08:00:00+08:00"), details: { foods: ["banana", "egg"] } }];
test("food sheet shows tried count and birthday goal", () => {
  const html = renderToStaticMarkup(createElement(SolidsFoodsSheet, { entries, now, birthDate: "2026-03-28", onClose: () => undefined }));
  assert.match(html, /2 foods tried/);
  assert.match(html, /Goal: 100 foods by 28 Mar 2027/);
  assert.match(html, /98 to go/);
});
test("allergen sheet includes keep-in and reaction information", () => {
  const oldEgg = [{ ...entries[0], startedAt: now - 9 * 86400000, details: { foods: ["egg"] } }];
  const html = renderToStaticMarkup(createElement(SolidsAllergenRows, { entries: oldEgg, now }));
  assert.match(html, /Keep it in/);
  const reacted: SolidsEntry[] = [{ ...entries[0], details: { foods: ["egg"], reactions: ["rash"] } }];
  const reactionHtml = renderToStaticMarkup(createElement(SolidsAllergenRows, { entries: reacted, now }));
  assert.match(reactionHtml, /Reaction logged/);
});
