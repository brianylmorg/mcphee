import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { SleepStateControl } from "./SleepStateControl";
import { calculateNapZones } from "@/lib/sleep-windows";

const napHintInput = {
  current: { index: 1, awakeSince: Date.now() },
  normal: calculateNapZones([1, 2, 3].map((n) => ({
    date: `2026-10-0${n}`, wakeWindowCount: 1, wakeWindowTotalMs: (60 + n) * 60_000,
    napCount: 0, napTotalMs: 0, napDurationsMs: [], naps: [],
    wakeWindows: [{ index: 1, startedAt: 0, durationMs: (60 + n) * 60_000, endsIn: "nap" as const }],
  }))),
};

test("awake fills the toggle with the current state, its timer and a switch to sleep", () => {
  const html = renderToStaticMarkup(createElement(SleepStateControl, {
    state: "awake",
    elapsedLabel: "1:20",
    disabled: false,
    onSelect: () => undefined,
  }));

  assert.match(html, /data-state="awake"/);
  assert.match(html, />Awake</);
  assert.equal((html.match(/>1:20</g) ?? []).length, 1);
  // The other state peeks in on the right as the single action.
  assert.equal((html.match(/<button/g) ?? []).length, 1);
  assert.match(html, /data-scene="awake" data-role="current"/);
  assert.match(html, /data-scene="sleeping" data-role="peek"/);
  assert.match(html, /aria-label="Set state to Sleeping"/);
  assert.match(html, />Sleep</);
  assert.doesNotMatch(html, /aria-label="Set state to Awake"/);
});

test("sleeping offers a wake-up switch and keeps the timer", () => {
  const html = renderToStaticMarkup(createElement(SleepStateControl, { state: "sleeping", elapsedLabel: "0:42", disabled: true, onSelect: () => undefined }));
  assert.match(html, /data-state="sleeping"/);
  assert.match(html, />Sleeping</);
  assert.match(html, />0:42</);
  assert.match(html, /data-scene="sleeping" data-role="current"/);
  assert.match(html, /data-scene="awake" data-role="peek"/);
  assert.match(html, /aria-label="Set state to Awake"[^>]*disabled=""/);
  assert.match(html, />Wake up</);
});

test("both scenes stay mounted (for the carousel) and are hidden from assistive tech", () => {
  const html = renderToStaticMarkup(createElement(SleepStateControl, { state: "awake", elapsedLabel: "0:05", disabled: false, onSelect: () => undefined }));
  assert.equal((html.match(/aria-hidden="true" class="sleep-scene"/g) ?? []).length, 2);
  assert.match(html, /sb-painted-day/);
  assert.match(html, /sb-painted-night/);
  assert.match(html, /class="sb-sun-arc sb-pos"/);
  assert.match(html, /class="sb-moon-arc sb-pos"/);
  // He runs the meadow chasing a bee by day, and sleeps on the hill at night.
  assert.equal((html.match(/src="\/storybook\/bee-up\.webp"/g) ?? []).length, 1);
  assert.match(html, /class="sb-kid-runner"/);
  assert.match(html, /kid-run\.webp/);
  assert.match(html, /class="sb-kid-bee"/);
  assert.match(html, /kid-sleep\.webp/);
  assert.equal((html.match(/sb-star-twinkle/g) ?? []).length, 6);
  // Painted layers are decorative: empty alt text.
  assert.ok((html.match(/<img /g) ?? []).length > 10);
  assert.doesNotMatch(html, /<img [^>]*alt="[^"]/);
});

test("an untimed state shows the hint in small text", () => {
  const html = renderToStaticMarkup(createElement(SleepStateControl, { state: "awake", since: null, disabled: false, onSelect: () => undefined }));
  assert.match(html, /mt-0\.5 text-sm[^"]*">Not timed yet</);
});

test("the awake timer glows in his nap zone, with words only for screen readers", () => {
  const render = (state: "awake" | "sleeping", minutesAwake: number) => renderToStaticMarkup(createElement(SleepStateControl, {
    state, disabled: false, onSelect: () => undefined,
    napHintInput: { ...napHintInput, current: { index: 1, awakeSince: Date.now() - minutesAwake * 60_000 } },
  }));
  // Just woke: no glow yet; screen readers hear the countdown (zone opens at about 1h 1.5m).
  const early = render("awake", 0);
  assert.doesNotMatch(early, /data-nap-status/);
  assert.match(early, /class="sr-only">\. Nap in 1h [12]m\./);
  // In his zone (1h 1.5m - 1h 2.5m): the timer glows.
  assert.match(render("awake", 62), /data-nap-status="in"[^>]*class="sleep-elapsed/);
  // Past it: the timer pulses.
  assert.match(render("awake", 90), /data-nap-status="past"/);
  // Asleep: no nap hint at all.
  const sleeping = render("sleeping", 62);
  assert.doesNotMatch(sleeping, /data-nap-status|Nap time/);
});

test("awake shows his expected nap window as clock times; asleep and age guide do not", () => {
  const awakeSince = Date.UTC(2026, 11, 5, 2, 0); // 10:00 SGT; his zone is about 1h01–1h03
  const render = (state: "awake" | "sleeping", input = napHintInput) => renderToStaticMarkup(createElement(SleepStateControl, {
    state, disabled: false, onSelect: () => undefined,
    napHintInput: { ...input, current: { index: 1, awakeSince } },
  }));
  assert.match(render("awake"), /class="sleep-zone-clock[^"]*">Nap 11:0\d–11:0\d</);
  assert.doesNotMatch(render("sleeping"), /sleep-zone-clock/);
  const ageOnly = { ...napHintInput, normal: calculateNapZones([]), ageGuide: { fromMs: 60 * 60_000, toMs: 90 * 60_000 } };
  assert.doesNotMatch(render("awake", ageOnly), /sleep-zone-clock/);
});

test("asleep shows a short nap target under the timer, with a full sentence for screen readers", () => {
  const since = Date.UTC(2026, 11, 5, 5, 0); // 13:00 SGT
  const render = (napTarget: import("@/lib/nap-target").NapTarget | null, state: "awake" | "sleeping" = "sleeping") => renderToStaticMarkup(createElement(SleepStateControl, {
    state, since, disabled: false, onSelect: () => undefined, napTarget,
  }));
  const min = 120 * 60_000;
  const normal = render({ kind: "target", fromMs: 35 * 60_000, toMs: 73 * 60_000, behind: false, minMs: min, bedtimeCapped: false });
  assert.match(normal, /<span aria-hidden="true">Aim 35m–1h13 · by 14:13<\/span><span class="sr-only">Aim for a 35m–1h13 nap, waking between 13:35 and 14:13/);
  assert.match(render({ kind: "target", fromMs: 0, toMs: 50 * 60_000, behind: false, minMs: min, bedtimeCapped: false }), />Up to 50m · by 13:50</);
  assert.match(render({ kind: "target", fromMs: min, toMs: min, behind: true, minMs: min, bedtimeCapped: false }), />Aim 2h00 · short day<.*under 2h00 of naps/);
  assert.match(render({ kind: "done" }), />Nap max reached</);
  const bedtimeCopy = render({ kind: "target", fromMs: 0, toMs: 20 * 60_000, behind: false, minMs: min, bedtimeCapped: true });
  assert.match(bedtimeCopy, />Wake by 13:20 · bedtime</);
  const bedtimeNow = render({ kind: "target", fromMs: 0, toMs: 0, behind: false, minMs: min, bedtimeCapped: true });
  assert.match(bedtimeNow, />Wake now · bedtime</);
  assert.doesNotMatch(render(null), /sleep-zone-clock/);
  assert.doesNotMatch(render({ kind: "done" }, "awake"), /Nap max/);
  // Short enough to stay left of the sleeping kid (~24 characters at 11px).
  for (const text of ["Aim 1h05–2h00 · by 13:18", "Aim 2h00 · short day", "Up to 1h50 · by 13:50", "Wake by 13:20 · bedtime", "Wake now · bedtime"]) assert.ok(text.length <= 24);
});
