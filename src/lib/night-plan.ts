import { feedsInNight, nightSleepWindows, type BlipSleep, type NightFeed } from "./sleep-blips";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const NIGHT_SLOT_LABELS = { evening: "Evening", midnight: "01:00", early: "05:00" } as const;
export type NightSlot = keyof typeof NIGHT_SLOT_LABELS;
const CLOCK_ORDER: NightSlot[] = ["evening", "midnight", "early"];
const WEAN_ORDER: NightSlot[] = ["evening", "early", "midnight"];
export type NightPlanInputs = {
  sleeps: readonly BlipSleep[];
  /** Zero represents a breastfeed; missing/invalid bottle amounts are unknown too. */
  feeds: readonly NightFeed[];
  weights: readonly { measuredAt: number; weightG: number }[];
  isSick: boolean;
  now: number;
};
export type SlotPlan = {
  mode: "active" | "usual" | "gone" | "settle-first" | "locked" | "unknown";
  usualMl?: number;
  tonightMl?: number;
  /** Usable night totals for this slot, newest first (up to seven nights). */
  recentMl?: number[];
};
export type NightPlan = {
  status: "ready" | "paused" | "not-enough-data";
  reason?: "sick mode" | "milk below 700 ml on both previous days" | "weight has fallen";
  note?: "weigh";
  activeSlot: NightSlot | null;
  slots: Partial<Record<NightSlot, SlotPlan>>;
  dayMilkMl: number;
  dayTargetMl: 650;
};

export function slotForTime(ms: number): NightSlot | null {
  const hour = new Date(ms + 8 * HOUR).getUTCHours();
  return hour >= 18 ? "evening" : hour < 4 ? "midnight" : hour < 7 ? "early" : null;
}

/** An open night, including a closed sleep within its five-minute merge window. */
export function currentNightSlot({ sleeps, now }: Pick<NightPlanInputs, "sleeps" | "now">): NightSlot | null {
  const slot = slotForTime(now);
  if (!slot) return null;
  const night = nightSleepWindows(sleeps, now)[0];
  return night && now > night.startedAt + 30 * 60_000
    && (night.endedAt == null || (night.endedAt <= now && now - night.endedAt <= 5 * 60_000))
    ? slot : null;
}

/** Night bottles are formula, made in 30 ml scoops (B, 2 Jan 2027), so sizes are multiples of 30. */
export const NIGHT_STEP_ML = 30;
const round30 = (ml: number) => Math.round(ml / NIGHT_STEP_ML) * NIGHT_STEP_ML;
const knownMl = (feed: NightFeed) => Number.isFinite(feed.amountMl) && feed.amountMl > 0 ? feed.amountMl : 0;

export function computeNightPlan({ sleeps, feeds, weights, isSick, now }: NightPlanInputs): NightPlan {
  const dayStart = Math.floor((now + HOUR) / DAY) * DAY - HOUR; // 07:00 SGT = 23:00 UTC
  const milkBetween = (start: number, end: number) => feeds.filter((f) => f.startedAt >= start && f.startedAt < end);
  const total = (rows: readonly NightFeed[]) => rows.reduce((sum, f) => sum + knownMl(f), 0);
  const plan: NightPlan = {
    status: "ready", activeSlot: null, slots: {},
    dayMilkMl: total(milkBetween(dayStart, now + 1)), dayTargetMl: 650,
  };
  const sortedWeights = weights.filter((w) => w.measuredAt <= now && Number.isFinite(w.weightG) && w.weightG > 0)
    .slice().sort((a, b) => b.measuredAt - a.measuredAt);
  const previousDays = [1, 2].map((days) => milkBetween(dayStart - days * DAY, dayStart - (days - 1) * DAY));
  if (isSick) plan.reason = "sick mode";
  else if (previousDays.every((rows) => rows.length > 0 && total(rows) < 700)) plan.reason = "milk below 700 ml on both previous days";
  else if (sortedWeights.length >= 2 && sortedWeights[0].weightG < sortedWeights[1].weightG) plan.reason = "weight has fallen";
  if (plan.reason) return { ...plan, status: "paused" };

  const history = nightSleepWindows(sleeps, now)
    .filter((night) => night.endedAt != null && night.endedAt <= now && night.startedAt >= now - 10 * DAY).slice(0, 7);
  if (history.length < 4) return { ...plan, status: "not-enough-data" };
  const totalsBySlot = {} as Record<NightSlot, number[]>;
  for (const slot of CLOCK_ORDER) {
    const usableTotals = history.flatMap((night) => {
      const rows = feedsInNight(feeds, night, now).filter((feed) => slotForTime(feed.startedAt) === slot);
      return rows.some((feed) => !Number.isFinite(feed.amountMl) || feed.amountMl <= 0) ? [] : [total(rows)];
    });
    totalsBySlot[slot] = usableTotals;
    if (usableTotals.length >= 2 && usableTotals[0] === 0 && usableTotals[1] === 0) {
      plan.slots[slot] = { mode: "gone" };
      continue;
    }
    const nonzero = usableTotals.filter((ml) => ml > 0).sort((a, b) => a - b);
    if (usableTotals.length < 2 || nonzero.length === 0) {
      plan.slots[slot] = { mode: "unknown" };
      continue;
    }
    const middle = Math.floor(nonzero.length / 2);
    const usualMl = round30(nonzero.length % 2 ? nonzero[middle] : (nonzero[middle - 1] + nonzero[middle]) / 2);
    plan.slots[slot] = { mode: "usual", usualMl, tonightMl: usualMl };
  }
  for (const slot of CLOCK_ORDER) plan.slots[slot] = { ...plan.slots[slot]!, recentMl: totalsBySlot[slot] };
  plan.activeSlot = WEAN_ORDER.find((slot) => plan.slots[slot]?.mode !== "gone") ?? null;
  if (!plan.activeSlot) return plan;
  const active = plan.slots[plan.activeSlot]!;
  if (active.mode === "unknown") return plan;
  if (plan.activeSlot === "midnight") {
    const latest = sortedWeights[0];
    const earlier = latest && sortedWeights.find((w) => latest.measuredAt - w.measuredAt >= 7 * DAY);
    const gaining = latest && earlier && now - latest.measuredAt <= 14 * DAY
      && (latest.weightG - earlier.weightG) / ((latest.measuredAt - earlier.measuredAt) / (7 * DAY)) >= 70;
    if (!gaining) {
      active.mode = "locked";
      plan.note = "weigh";
      return plan;
    }
  }
  // Pace (B, 2 Jan 2027, after checking the research): one 30 ml step, held for two nights.
  // Sizing from the larger of the last two usable nights means a step drops only after two nights
  // at or under it (Raising Children Network: 20–30 ml every second night). A zero night holds.
  const m = Math.max(...totalsBySlot[plan.activeSlot].slice(0, 2));
  active.mode = m <= 60 ? "settle-first" : "active";
  active.tonightMl = m <= 60 ? 0
    : Math.max(60, Math.min(round30(m - NIGHT_STEP_ML), active.usualMl! + NIGHT_STEP_ML, Math.max(active.usualMl!, round30(m))));
  return plan;
}

/** Shared Tonight line, ordered by clock rather than weaning order. */
export function nightPlanTonightText(plan: NightPlan): string {
  return CLOCK_ORDER.flatMap((slot) => {
    const size = plan.slots[slot];
    if (!size || size.mode === "gone" || size.mode === "unknown") return [];
    const label = NIGHT_SLOT_LABELS[slot];
    return [size.mode === "settle-first" ? `${label}: settle first` : `${label} ${size.tonightMl} ml`];
  }).join(" · ");
}

/**
 * Under the sleeping timer at night (B, 2 Jan 2027): the next slot tonight that has a size and no feed yet.
 * Kept <=24 characters, like the nap target, to stay left of the sleeping art.
 */
export function nextNightTargetText(plan: NightPlan, { sleeps, feeds, now }: Pick<NightPlanInputs, "sleeps" | "feeds" | "now">): string | null {
  if (plan.status !== "ready") return null;
  const slotNow = slotForTime(now);
  const night = nightSleepWindows(sleeps, now)[0];
  if (!slotNow || !night || night.endedAt != null) return null;
  const fed = new Set(feedsInNight(feeds, night, now).map((feed) => slotForTime(feed.startedAt)));
  const slot = CLOCK_ORDER.slice(CLOCK_ORDER.indexOf(slotNow)).find((s) => {
    const size = plan.slots[s];
    return size && !fed.has(s) && (size.mode === "settle-first" || ((size.mode === "active" || size.mode === "usual" || size.mode === "locked") && (size.tonightMl ?? 0) > 0));
  });
  if (!slot) return null;
  const size = plan.slots[slot]!;
  return size.mode === "settle-first" ? `${NIGHT_SLOT_LABELS[slot]} · settle first` : `${NIGHT_SLOT_LABELS[slot]} bottle · ${size.tonightMl} ml`;
}

/**
 * Morning brief line (B, 1 Jan 2027): last night's feeds against the targets the plan set at bedtime.
 * `plan` is computeNightPlan at that night's bedtime; `feeds` are that night's qualifying feeds.
 */
export function nightPlanReviewText(plan: NightPlan, feeds: readonly NightFeed[]): string {
  if (plan.status === "paused") return `Night plan paused (${plan.reason}).`;
  if (plan.status === "not-enough-data") return "Night plan: needs 4 logged nights.";
  const parts = CLOCK_ORDER.flatMap((slot) => {
    const size = plan.slots[slot];
    const rows = feeds.filter((feed) => slotForTime(feed.startedAt) === slot);
    const had = rows.some((feed) => !Number.isFinite(feed.amountMl) || feed.amountMl <= 0)
      ? null : rows.reduce((sum, feed) => sum + knownMl(feed), 0);
    const label = NIGHT_SLOT_LABELS[slot];
    const hadText = had == null ? "breastfeed" : `${had} ml`;
    if (!size || size.mode === "unknown") return rows.length ? [`${label} ${hadText}`] : [];
    if (size.mode === "gone") return rows.length ? [`${label} ${hadText} (was gone)`] : [];
    const target = size.mode === "settle-first" ? 0 : size.tonightMl ?? 0;
    const targetText = size.mode === "settle-first" ? "settle first" : `${target} ml`;
    const verdict = had == null || !rows.length ? "" : had <= target ? " met" : " over";
    return [`${label} ${targetText} → ${rows.length ? hadText : "none"}${verdict}`];
  });
  return parts.length ? `Night plan: ${parts.join(" · ")}.` : "Night plan: no night feeds left to shrink.";
}

export type LadderRow = {
  slot: NightSlot;
  label: string;
  /** Tonight's step (bold), then the steps still to come (faded). */
  now: string;
  next: string[];
  note: string;
};

const stepsDown = (fromMl: number) => {
  const steps: string[] = [];
  for (let ml = fromMl - NIGHT_STEP_ML; ml >= 60; ml -= NIGHT_STEP_ML) steps.push(String(ml));
  return [...steps, "settle"];
};
/** Two nights per step; the settle-first stage then takes two bottle-free nights to be gone. */
const nightsFor = (steps: number) => `about ${steps * 2} nights`;

/** Per-slot progression for Sleep charts → Night plan (B, 2 Jan 2027). Active slot first, gone slots last. */
export function nightPlanLadder(plan: NightPlan): LadderRow[] {
  if (plan.status !== "ready") return [];
  const order = [...WEAN_ORDER].sort((a, b) => {
    const rank = (slot: NightSlot) => slot === plan.activeSlot ? 0 : plan.slots[slot]?.mode === "gone" ? 2 : 1;
    return rank(a) - rank(b);
  });
  const activeLabel = plan.activeSlot === "evening" ? "evening" : plan.activeSlot ? NIGHT_SLOT_LABELS[plan.activeSlot] : "";
  return order.flatMap((slot): LadderRow[] => {
    const size = plan.slots[slot];
    if (!size) return [];
    const label = NIGHT_SLOT_LABELS[slot];
    const recent = (size.recentMl ?? []).slice(0, 4).reverse().join(" · ");
    switch (size.mode) {
      case "gone":
        return [{ slot, label, now: "Gone", next: [], note: `No ${slot === "evening" ? "evening" : label} bottle on the last 2 nights` }];
      case "unknown":
        return [{ slot, label, now: "Not sized yet", next: [], note: "Log bottle amounts (breastfeeds can't be sized)" }];
      case "settle-first":
        return [{ slot, label, now: "Settle first tonight", next: ["gone"], note: `Last nights ${recent} ml · gone after 2 nights without it` }];
      case "active": {
        const next = stepsDown(size.tonightMl!);
        return [{ slot, label, now: `${size.tonightMl} ml tonight`, next, note: `Last nights ${recent} ml · ${nightsFor(next.length + 1)} left` }];
      }
      default: {
        const from = size.usualMl ?? size.tonightMl ?? 0;
        const next = stepsDown(from);
        const wait = size.mode === "locked" ? "Starts after a weight gain of 70 g a week" : `Starts when the ${activeLabel} bottle is gone`;
        return [{ slot, label, now: `${from} ml`, next, note: `${wait} · ${nightsFor(next.length + 1)}` }];
      }
    }
  });
}
