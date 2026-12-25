import assert from "node:assert/strict";
import test from "node:test";

import { latestNapWakeAt, napTarget, usualNapCount, NAP_TARGET_CAP_MS } from "./nap-target";
import type { NapZone } from "./sleep-windows";

const minute = 60_000;
const hour = 60 * minute;
// 5 Dec 2026, 00:00 SGT.
const day = Date.UTC(2026, 11, 4, 16, 0);
const at = (h: number, m = 0) => day + h * hour + m * minute;
const guide = { minMs: 2 * hour, maxMs: 3 * hour, napCount: 3 };
const zone = (medianMin: number): NapZone => ({ count: 10, medianMs: medianMin * minute, fromMs: 0, toMs: 0, lookbackDays: 14, startMinute: 0, endMinute: 0 });
const lengths = { 1: zone(60), 2: zone(72), 3: zone(40) };
const night = { startedAt: at(-3), endedAt: at(7) };

test("splits what is left of the 2–3 h guide by his usual nap lengths", () => {
  const sessions = [night, { startedAt: at(10), endedAt: at(11, 6) }, { startedAt: at(13), endedAt: null }];
  const target = napTarget({ sessions, sleepStartedAt: at(13), guide, napIndex: 2, usualCount: 3, napLengths: lengths });
  // 66m so far: 54m–114m left, this nap's share 72/(72+40).
  assert.deepEqual(target, { kind: "target", fromMs: 35 * minute, toMs: 73 * minute, behind: false, minMs: 2 * hour, bedtimeCapped: false });
});

test("the last nap gets everything left, capped at 2 h", () => {
  const sessions = [night, { startedAt: at(12), endedAt: at(12, 20) }, { startedAt: at(14), endedAt: null }];
  const target = napTarget({ sessions, sleepStartedAt: at(14), guide, napIndex: 2, usualCount: 2, napLengths: lengths });
  assert.deepEqual(target, { kind: "target", fromMs: 100 * minute, toMs: NAP_TARGET_CAP_MS, behind: false, minMs: 2 * hour, bedtimeCapped: false });
});

test("past the minimum it is 'up to'; at the maximum it is done", () => {
  const long = [night, { startedAt: at(9), endedAt: at(11, 10) }, { startedAt: at(14), endedAt: null }];
  const upTo = napTarget({ sessions: long, sleepStartedAt: at(14), guide, napIndex: 2, usualCount: 3, napLengths: lengths });
  assert.equal(upTo?.kind === "target" && upTo.fromMs, 0);
  const full = [night, { startedAt: at(9), endedAt: at(12) }, { startedAt: at(14), endedAt: null }];
  assert.deepEqual(napTarget({ sessions: full, sleepStartedAt: at(14), guide, napIndex: 2, usualCount: 3, napLengths: lengths }), { kind: "done" });
});

test("no target at night, at bedtime, without an age guide, or before morning wake", () => {
  const base = { guide, napIndex: 1, usualCount: 3, napLengths: lengths };
  assert.equal(napTarget({ ...base, sessions: [night, { startedAt: at(18, 30), endedAt: null }], sleepStartedAt: at(18, 30) }), null);
  assert.equal(napTarget({ ...base, sessions: [{ startedAt: at(5), endedAt: null }], sleepStartedAt: at(5) }), null);
  assert.equal(napTarget({ ...base, guide: null, sessions: [night, { startedAt: at(10), endedAt: null }], sleepStartedAt: at(10) }), null);
});

test("unknown nap lengths split evenly; an extra nap counts as the last", () => {
  const sessions = [night, { startedAt: at(10), endedAt: null }];
  assert.deepEqual(napTarget({ sessions, sleepStartedAt: at(10), guide, napIndex: 1, usualCount: 3, napLengths: {} }), { kind: "target", fromMs: 40 * minute, toMs: 60 * minute, behind: false, minMs: 2 * hour, bedtimeCapped: false });
  const extra = napTarget({ sessions, sleepStartedAt: at(10), guide, napIndex: 5, usualCount: 3, napLengths: {} });
  assert.deepEqual(extra, { kind: "target", fromMs: 2 * hour, toMs: NAP_TARGET_CAP_MS, behind: false, minMs: 2 * hour, bedtimeCapped: false });
});

test("usual nap count is the median of recent finished, well days", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((date, i) => ({
    date, napCount: [3, 2, 3, 9, 1][i], wakeWindowCount: 0, wakeWindowTotalMs: 0, napTotalMs: 0, wakeWindows: [], napDurationsMs: [], naps: [],
  }));
  assert.equal(usualNapCount(days, "2026-12-05", (date) => date === "2026-12-04"), 3);
  assert.equal(usualNapCount(days.slice(0, 2), "2026-12-05"), null);
});

test("after a day with little sleep logged, the last nap is capped and flagged behind", () => {
  // Back from childcare with 20m of naps: 1h40–2h40 left, but one nap stops at 2h.
  const sessions = [night, { startedAt: at(10), endedAt: at(10, 20) }, { startedAt: at(16), endedAt: null }];
  const target = napTarget({ sessions, sleepStartedAt: at(16), guide: { ...guide, minMs: 2.5 * hour }, napIndex: 2, usualCount: 2, napLengths: lengths });
  assert.deepEqual(target, { kind: "target", fromMs: NAP_TARGET_CAP_MS, toMs: NAP_TARGET_CAP_MS, behind: true, minMs: 2.5 * hour, bedtimeCapped: false });
});


test("latest nap wake uses the usual bedtime minus the age-floored before-bed median", () => {
  const bedtime = { ...zone(180), startMinute: 0, endMinute: 19 * 60 + 30 };
  const ageGuide = { fromMs: 2.5 * hour, toMs: 3.5 * hour };
  assert.equal(latestNapWakeAt({ sleepStartedAt: at(14), bedtime, ageGuide }), at(16, 30));
  assert.equal(latestNapWakeAt({ sleepStartedAt: at(14), bedtime: null, ageGuide }), null);
  assert.equal(latestNapWakeAt({ sleepStartedAt: at(14), bedtime: { ...bedtime, endMinute: 15 * 60 + 59 }, ageGuide }), null);
  assert.equal(latestNapWakeAt({ sleepStartedAt: at(14), bedtime: { ...bedtime, medianMs: 2 * hour }, ageGuide }), at(17));
});

test("bedtime cap shortens a target, including to zero, while absent caps preserve it", () => {
  const sessions = [night, { startedAt: at(14), endedAt: null }];
  const base = { sessions, sleepStartedAt: at(14), guide, napIndex: 1, usualCount: 1, napLengths: lengths };
  const capped = napTarget({ ...base, latestWakeAt: at(15) });
  assert.deepEqual(capped, { kind: "target", fromMs: hour, toMs: hour, behind: false, minMs: 2 * hour, bedtimeCapped: true });
  const past = napTarget({ ...base, latestWakeAt: at(13) });
  assert.equal(past?.kind === "target" && past.toMs, 0);
  assert.equal(past?.kind === "target" && past.bedtimeCapped, true);
  const uncapped = napTarget(base);
  assert.equal(uncapped?.kind === "target" && uncapped.bedtimeCapped, false);
});

test("usual nap count leaves out trend-excluded days", () => {
  const days = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"].map((date, i) => ({
    date, napCount: [3, 3, 3, 1][i], wakeWindowCount: 0, wakeWindowTotalMs: 0, napTotalMs: 0, wakeWindows: [], napDurationsMs: [], naps: [],
  }));
  assert.equal(usualNapCount(days.slice(1), "2026-12-24"), null);
  assert.equal(usualNapCount(days, "2026-12-24"), 3);
});
