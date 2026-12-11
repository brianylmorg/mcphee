import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SolidsLogModal, { buildSolidsDetails, finalizeSolidsFoods } from "./SolidsLogModal";

const props = { babyId: "baby-1", userId: "user-1", recentEntries: [], onClose: () => undefined, onSuccess: () => undefined };
test("solids form renders choices and disables an empty save", () => {
  const html = renderToStaticMarkup(createElement(SolidsLogModal, props));
  assert.match(html, /Log solids/); assert.match(html, /Breakfast/); assert.match(html, /Save solids/); assert.match(html, /disabled=""[^>]*>Save solids/);
});
test("solids form prefills an existing diary entry", () => {
  const html = renderToStaticMarkup(createElement(SolidsLogModal, { ...props, activity: { id: "a1", started_at: Date.parse("2026-10-07T10:00:00+08:00"), details: JSON.stringify({ meal: "lunch", foods: ["egg"], dish: "Egg porridge", texture: "mashed", amount: "some", response: "loved", reactions: ["rash"], notes: "Fine", servings: 0.5, source: "childcare", importText: "original" }) } }));
  assert.match(html, /Edit solids/); assert.match(html, /Egg porridge/); assert.match(html, /Remove Egg/); assert.match(html, /<textarea[^>]*>Fine<\/textarea>/);
});
test("cleared choices serialize empty strings and arrays while preserving import metadata", () => {
  assert.deepEqual(buildSolidsDetails({ meal: "", foods: ["egg"], dish: "", texture: "", amount: "", response: "", reactions: [], notes: "", servings: 0.5, source: "childcare", importText: "original" }), { meal: "", foods: ["egg"], dish: "", texture: "", amount: "", response: "", reactions: [], notes: "", servings: 0.5, source: "childcare", importText: "original" });
});
test("save finalization matches foods from an unblurred dish", () => {
  assert.deepEqual(finalizeSolidsFoods([], "", "banana and egg porridge"), ["banana", "egg"]);
});
test("save finalization adds a still-pending food input", () => {
  assert.deepEqual(finalizeSolidsFoods([], "Banana", ""), ["banana"]);
});
