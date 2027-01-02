import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NightPlanSummary } from "./NightPlanSummary";
import type { NightPlan } from "@/lib/night-plan";

const base: NightPlan = { status: "ready", activeSlot: "evening", dayMilkMl: 540, dayTargetMl: 650,
  slots: {
    evening: { mode: "active", usualMl: 150, tonightMl: 120, recentMl: [150, 120] },
    midnight: { mode: "usual", usualMl: 150, tonightMl: 150 },
    early: { mode: "gone" },
  } };
const render = (override: Partial<NightPlan> = {}) => renderToStaticMarkup(createElement(NightPlanSummary, { plan: { ...base, ...override } }));

test("ladder shows each slot's progression, the reminder and the rule, with no controls", () => {
  const html = render();
  assert.match(html, /<h3[^>]*>Night plan<\/h3>/);
  assert.match(html, /Shrinking the evening bottle. Always feed him if he will not settle./);
  assert.match(html, /120 ml tonight/);
  assert.match(html, /Last nights 120 · 150 ml · about 8 nights left/);
  assert.match(html, /Starts when the evening bottle is gone · about 10 nights/);
  assert.match(html, /No 05:00 bottle on the last 2 nights/);
  assert.ok(html.indexOf(">Evening<") < html.indexOf(">01:00<") && html.indexOf(">01:00<") < html.indexOf(">05:00<"));
  assert.match(html, /Each step is one 30 ml scoop, held for 2 nights/);
  assert.doesNotMatch(html, /<button|<input|undefined|NaN/);
});

test("paused and not-enough-data states have no ladder", () => {
  const paused = render({ status: "paused", reason: "sick mode", slots: {} });
  assert.match(paused, /Paused: sick mode. Feed on demand./);
  assert.doesNotMatch(paused, /<dl|scoop/);
  assert.match(render({ status: "not-enough-data", slots: {} }), /Needs 4 logged nights./);
});

test("settle, locked, unknown and all gone states", () => {
  const settle = render({ slots: { evening: { mode: "settle-first", tonightMl: 0, recentMl: [50, 0] } } });
  assert.match(settle, /Dropping the evening bottle/);
  assert.match(settle, /Settle first tonight/);
  assert.match(render({ activeSlot: "midnight", slots: { midnight: { mode: "locked", usualMl: 150, tonightMl: 150 } } }), /Weigh him to start on the 01:00 bottle/);
  const unknown = render({ slots: { evening: { mode: "unknown" } } });
  assert.match(unknown, /Log bottle amounts to size the evening bottle/);
  assert.doesNotMatch(unknown, /undefined|NaN/);
  assert.match(render({ activeSlot: null, slots: {} }), /All night feeds gone/);
});
