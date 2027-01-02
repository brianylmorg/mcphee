import assert from "node:assert/strict";
import test from "node:test";
import { computeNightPlan, currentNightSlot, nightPlanTonightText, slotForTime, nextNightTargetText, nightPlanReviewText, nightPlanLadder, type NightPlanInputs } from "./night-plan";

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+08:00`);
const DAY = 86400_000;
const now = at("2026-11-12", "17:00");
// Oldest to newest; daytime feeds keep the low-intake gate out of slot tests.
function input(evening = [120, 120, 120, 120], early = [90, 90, 90, 90], midnight = [150, 150, 150, 150]): NightPlanInputs {
  const sleeps = evening.map((_, i) => ({ startedAt: at("2026-11-08", "20:00") + i * DAY, endedAt: at("2026-11-09", "07:00") + i * DAY }));
  const feeds = sleeps.flatMap((sleep, i) => [
    { startedAt: sleep.startedAt - 8 * 3600_000, amountMl: 800 },
    ...[[1, evening[i]], [5, midnight[i]], [9, early[i]]].flatMap(([hour, amountMl]) => amountMl == null ? [] : [{ startedAt: sleep.startedAt + hour * 3600_000, amountMl }]),
  ]);
  return { sleeps, feeds, weights: [], isSick: false, now };
}
const plan = (evening?: number[], early?: number[], midnight?: number[]) => computeNightPlan(input(evening, early, midnight));

test("one 30 ml step held for two nights, in formula-scoop multiples; holds or raises after larger feeds", () => {
  assert.equal(plan().slots.evening?.tonightMl, 90);
  assert.equal(plan([120, 120, 120, 90]).slots.evening?.tonightMl, 90, "one night at the new size holds it");
  assert.equal(plan([120, 120, 90, 90]).slots.evening?.tonightMl, 60, "two nights at it drop a step");
  assert.equal(plan([120, 120, 90, 1]).slots.evening?.tonightMl, 60, "a zero night counts as at or under");
  assert.equal(plan([120, 120, 120, 1]).slots.evening?.tonightMl, 90, "a zero night after a full one holds");
  assert.equal(plan([120, 120, 90, 120]).slots.evening?.tonightMl, 90);
  assert.equal(plan([120, 120, 90, 150]).slots.evening?.tonightMl, 120);
  assert.equal(plan([140, 140, 140, 140]).slots.evening?.tonightMl, 120, "odd amounts round to 30 ml");
  assert.equal(plan([80, 80, 80, 80]).slots.evening?.tonightMl, 60, "never below 60 ml before settle first");
  const capped = plan([90, 90, 90, 240]).slots.evening!;
  assert.equal(capped.tonightMl, capped.usualMl! + 30);
  for (const size of [plan(), plan([140, 140, 140, 140]), plan([100, 100, 110, 130])]) assert.equal(size.slots.evening!.tonightMl! % 30, 0);
});

test("settle first at 60 or less, zero on the last two usable nights moves to early then midnight", () => {
  assert.equal(plan([80, 80, 60, 60]).slots.evening?.mode, "settle-first");
  assert.equal(plan([80, 80, 60, 60]).slots.evening?.tonightMl, 0);
  // 1–5 ml are ignored, unlike a breastfeed represented by zero.
  assert.equal(plan([80, 80, 1, 5]).activeSlot, "early");
  assert.equal(plan([1, 1, 1, 1], [1, 1, 1, 1]).activeSlot, "midnight");
  assert.equal(plan([1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]).activeSlot, null);
});

test("breastfeeds make only their slot unusable; unknown holds its place and has no size", () => {
  const unknown = plan([0, 0, 0, 100]);
  assert.equal(unknown.status, "ready");
  assert.equal(unknown.activeSlot, "evening");
  assert.equal(unknown.slots.evening?.mode, "unknown");
  assert.equal(unknown.slots.evening?.tonightMl, undefined);
  assert.equal(unknown.slots.early?.mode, "usual");
  assert.doesNotMatch(nightPlanTonightText(unknown), /Evening/);
  const skipped = plan([120, 90, 0, 0]);
  assert.equal(skipped.slots.evening?.tonightMl, 90);
  const gone = input([120, 1, 1, 0]);
  assert.equal(computeNightPlan(gone).slots.evening?.mode, "gone");
  // Any breastfeed invalidates even a mixed breast/bottle slot.
  const mixed = input();
  mixed.feeds = [...mixed.feeds, ...mixed.sleeps.slice(1).map((s) => ({ startedAt: s.startedAt + 65 * 60_000, amountMl: 0 }))];
  assert.equal(computeNightPlan(mixed).slots.evening?.mode, "unknown");
});

test("midnight weight gate locks missing, stale, short or insufficient growth and unlocks at 70g/week", () => {
  const base = input([1, 1, 1, 1], [1, 1, 1, 1]);
  const latest = { measuredAt: now - DAY, weightG: 8000 };
  const earlier = { measuredAt: now - 8 * DAY, weightG: 7930 };
  for (const weights of [[], [latest], [latest, { ...earlier, measuredAt: now - 7 * DAY }], [latest, { ...earlier, weightG: 7940 }], [{ ...latest, measuredAt: now - 15 * DAY }, { ...earlier, measuredAt: now - 22 * DAY }]]) {
    const result = computeNightPlan({ ...base, weights });
    assert.equal(result.slots.midnight?.mode, "locked");
    assert.equal(result.slots.midnight?.tonightMl, 150);
    assert.equal(result.note, "weigh");
  }
  const result = computeNightPlan({ ...base, weights: [earlier, latest] });
  assert.equal(result.slots.midnight?.mode, "active");
  assert.equal(result.slots.midnight?.tonightMl, 120);
});

test("each pause reason returns no sizes", () => {
  const base = input();
  for (const [override, reason] of [
    [{ isSick: true }, "sick mode"],
    [{ feeds: base.feeds.filter((f) => f.amountMl !== 800) }, "milk below 700 ml on both previous days"],
    [{ weights: [{ measuredAt: now - DAY, weightG: 7900 }, { measuredAt: now - 8 * DAY, weightG: 8000 }] }, "weight has fallen"],
  ] as const) {
    const result = computeNightPlan({ ...base, ...override });
    assert.equal(result.status, "paused");
    assert.equal(result.reason, reason);
    assert.deepEqual(result.slots, {});
  }
  assert.notEqual(computeNightPlan({ ...base, feeds: [] }).status, "paused");
  assert.notEqual(computeNightPlan({ ...base, feeds: [{ startedAt: now - DAY, amountMl: 100 }] }).status, "paused");
});

test("needs four completed recent nights, keeps seven at most and excludes ongoing nights", () => {
  const base = input();
  for (const sleeps of [base.sleeps.slice(0, 3), base.sleeps.map((s) => ({ ...s, startedAt: s.startedAt - 11 * DAY, endedAt: s.endedAt! - 11 * DAY })), [...base.sleeps.slice(0, 3), { ...base.sleeps[3], endedAt: null }]]) {
    const result = computeNightPlan({ ...base, sleeps });
    assert.equal(result.status, "not-enough-data");
    assert.deepEqual(result.slots, {});
  }
  assert.equal(computeNightPlan({ ...base, sleeps: [...base.sleeps, { startedAt: now - 11 * DAY, endedAt: now - 10 * DAY }] }).slots.evening?.usualMl, 120);
  const eight = input([120, 120, 0, 0, 0, 0, 0, 0]);
  eight.sleeps = eight.sleeps.map((sleep) => ({ startedAt: sleep.startedAt - 4 * DAY, endedAt: sleep.endedAt! - 4 * DAY }));
  eight.feeds = eight.feeds.map((feed) => ({ ...feed, startedAt: feed.startedAt - 4 * DAY }));
  assert.equal(computeNightPlan(eight).slots.evening?.mode, "unknown", "eighth-oldest usable night cannot size a slot");
});

test("SGT slot boundaries and current night only after 30 minutes, open or just merged", () => {
  for (const [time, slot] of [["17:59", null], ["18:00", "evening"], ["23:59", "evening"], ["00:00", "midnight"], ["03:59", "midnight"], ["04:00", "early"], ["06:59", "early"], ["07:00", null]] as const) assert.equal(slotForTime(at("2026-11-12", time)), slot);
  const start = at("2026-11-11", "20:00");
  const sleeps = [{ startedAt: start, endedAt: null }];
  assert.equal(currentNightSlot({ sleeps, now }), null);
  assert.equal(currentNightSlot({ sleeps, now: start + 30 * 60_000 }), null);
  assert.equal(currentNightSlot({ sleeps, now: start + 31 * 60_000 }), "evening");
  assert.equal(currentNightSlot({ sleeps, now: at("2026-11-12", "01:00") }), "midnight");
  assert.equal(currentNightSlot({ sleeps: [], now: start + 3600_000 }), null);
  const closed = [{ startedAt: start, endedAt: start + 3600_000 }];
  assert.equal(currentNightSlot({ sleeps: closed, now: start + 64 * 60_000 }), "evening");
  assert.equal(currentNightSlot({ sleeps: closed, now: start + 66 * 60_000 }), null);
});

test("qualification shares bedtime exclusion and tiny feed rules; totals sum within slots", () => {
  const base = input();
  const extra = base.sleeps.flatMap((s) => [
    { startedAt: s.startedAt + 30 * 60_000, amountMl: 200 },
    { startedAt: s.startedAt + 70 * 60_000, amountMl: 30 },
    { startedAt: s.endedAt!, amountMl: 200 },
    { startedAt: s.startedAt + 80 * 60_000, amountMl: 5 },
  ]);
  assert.equal(computeNightPlan({ ...base, feeds: [...base.feeds, ...extra] }).slots.evening?.usualMl, 150);
});

test("milk day rolls at 07:00 and tonight text formats sizes, omissions and settle first", () => {
  const base = input([80, 80, 60, 60]);
  base.feeds = [...base.feeds, { startedAt: at("2026-11-12", "08:00"), amountMl: 540 }];
  const result = computeNightPlan(base);
  assert.equal(result.dayMilkMl, 540);
  assert.equal(nightPlanTonightText(result), "Evening: settle first · 01:00 150 ml · 05:00 90 ml");
  assert.doesNotMatch(nightPlanTonightText(plan([1, 1, 1, 1])), /Evening/);
  assert.equal(computeNightPlan({ ...base, now: at("2026-11-12", "06:59") }).dayMilkMl, 1100);
  assert.equal(computeNightPlan({ ...base, now: at("2026-11-12", "07:00") }).dayMilkMl, 0);
});

test("next night target: next unfed slot tonight, only while asleep at night", () => {
  const ready = plan([80, 80, 60, 60]); // evening settle first, 01:00 150, 05:00 90
  const bed = at("2026-11-12", "20:00");
  const asleep = [{ startedAt: bed, endedAt: null }];
  const text = (time: string, date: string, feeds: NightPlanInputs["feeds"] = [], sleeps: NightPlanInputs["sleeps"] = asleep) =>
    nextNightTargetText(ready, { sleeps, feeds, now: at(date, time) });
  assert.equal(text("21:00", "2026-11-12"), "Evening · settle first");
  assert.equal(text("23:00", "2026-11-12", [{ startedAt: at("2026-11-12", "22:30"), amountMl: 50 }]), "01:00 bottle · 150 ml");
  assert.equal(text("02:00", "2026-11-13"), "01:00 bottle · 150 ml");
  assert.equal(text("02:00", "2026-11-13", [{ startedAt: at("2026-11-13", "01:10"), amountMl: 140 }]), "05:00 bottle · 90 ml");
  assert.equal(text("05:30", "2026-11-13", [{ startedAt: at("2026-11-13", "05:10"), amountMl: 90 }]), null, "nothing left tonight");
  assert.equal(text("02:00", "2026-11-13", [], [{ startedAt: bed, endedAt: at("2026-11-13", "01:50") }]), null, "awake");
  assert.equal(text("12:00", "2026-11-13"), null);
  assert.ok(text("02:00", "2026-11-13")!.length <= 24);
  assert.equal(nextNightTargetText(computeNightPlan({ ...input(), isSick: true }), { sleeps: asleep, feeds: [], now: at("2026-11-13", "02:00") }), null);
});

test("review text compares last night's slots with the bedtime targets", () => {
  const bedPlan = plan([80, 80, 60, 60]); // evening settle first, 01:00 140 usual, 05:00 100 usual
  const night = at("2026-11-12", "20:00");
  const feeds = [
    { startedAt: night + 2 * 3600_000, amountMl: 50 },
    { startedAt: at("2026-11-13", "01:10"), amountMl: 130 },
  ];
  assert.equal(nightPlanReviewText(bedPlan, feeds), "Night plan: Evening settle first → 50 ml over · 01:00 150 ml → 130 ml met · 05:00 90 ml → none.");
  assert.match(nightPlanReviewText(bedPlan, [{ startedAt: at("2026-11-13", "01:10"), amountMl: 0 }]), /01:00 150 ml → breastfeed ·/);
  assert.equal(nightPlanReviewText(computeNightPlan({ ...input(), isSick: true }), feeds), "Night plan paused (sick mode).");
  const gone = plan([1, 1, 1, 1]);
  assert.match(nightPlanReviewText(gone, feeds), /^Night plan: Evening 50 ml \(was gone\) · /);
});

test("ladder: active slot first with its remaining steps, waiting slots next, gone last", () => {
  const ladder = nightPlanLadder(plan([1, 1, 120, 150], [1, 1, 1, 1])); // evening active (150 → 120 tonight), 05:00 gone, 01:00 waits at 150
  assert.deepEqual(ladder.map((row) => row.slot), ["evening", "midnight", "early"]);
  assert.deepEqual(ladder[0], { slot: "evening", label: "Evening", now: "120 ml tonight", next: ["90", "60", "settle"], note: "Last nights 0 · 0 · 120 · 150 ml · about 8 nights left" });
  assert.deepEqual(ladder[1], { slot: "midnight", label: "01:00", now: "150 ml", next: ["120", "90", "60", "settle"], note: "Starts when the evening bottle is gone · about 10 nights" });
  assert.deepEqual(ladder[2], { slot: "early", label: "05:00", now: "Gone", next: [], note: "No 05:00 bottle on the last 2 nights" });
  const settling = nightPlanLadder(plan([90, 0 + 1, 1, 50]))[0];
  assert.equal(settling.now, "Settle first tonight");
  assert.deepEqual(settling.next, ["gone"]);
  assert.match(nightPlanLadder(plan([1, 1, 1, 1], [1, 1, 1, 1]))[0].note, /^Starts after a weight gain of 70 g a week/, "locked midnight");
  assert.deepEqual(nightPlanLadder(computeNightPlan({ ...input(), isSick: true })), []);
});
