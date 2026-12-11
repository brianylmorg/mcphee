import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SolidsDayPanel from "./SolidsDayPanel";

const base = { dayStart: Date.parse("2026-12-11T00:00:00+08:00"), isToday: true, now: Date.parse("2026-12-11T12:00:00+08:00"), onLog: () => undefined, onEdit: () => undefined, onOpenFoods: () => undefined };
test("empty solids day offers logging", () => {
  const html = renderToStaticMarkup(createElement(SolidsDayPanel, { ...base, entries: [] }));
  assert.match(html, /No solids logged/);
  assert.match(html, /Log solids/);
});
test("solids day shows meals, new foods, and iron count", () => {
  const entries = [
    { id: "a", startedAt: Date.parse("2026-12-11T08:00:00+08:00"), details: { meal: "breakfast" as const, foods: ["banana"], amount: "some" as const } },
    { id: "b", startedAt: Date.parse("2026-12-11T12:00:00+08:00"), details: { meal: "lunch" as const, foods: ["egg"], amount: "taste" as const } },
  ];
  const html = renderToStaticMarkup(createElement(SolidsDayPanel, { ...base, entries }));
  assert.match(html, />2<\/span>/);
  assert.match(html, /New/);
  assert.match(html, /Iron-rich: 1 of 2 meals/);
});
