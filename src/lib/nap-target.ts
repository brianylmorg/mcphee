import { calculateDailyNaps, NIGHT_ENDS_HOUR } from "./daily-naps";
import type { DailyNapSession } from "./daily-naps";
import { LAST_NAP_INDEX, percentile } from "./sleep-windows";
import type { DailySleepWindows, NapZone } from "./sleep-windows";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const SGT_OFFSET_MS = 8 * HOUR_MS;
/** Sleeps from this hour (SGT) are bedtime, as in daily-naps. */
const BEDTIME_HOUR = 18;
/** No single nap is aimed past this (B agreed, 5 Dec 2026): it protects the next wake window. */
export const NAP_TARGET_CAP_MS = 2 * HOUR_MS;
/** His usual nap count needs at least this many recent days; otherwise the age guide's count is used. */
const MIN_COUNT_DAYS = 3;
const COUNT_LOOKBACK_DAYS = 14;

export type NapTarget =
  /** behind: this nap's share of the minimum is past the cap, so the day will likely end under the guide (common after childcare). */
  | { kind: "target"; fromMs: number; toMs: number; behind: boolean; minMs: number }
  /** Today's naps already reach the age maximum. */
  | { kind: "done" };

/**
 * His usual number of naps a day: the median over the last 14 finished days
 * (today and sick days left out) with at least one nap, rounded. Null with
 * fewer than three such days.
 */
export function usualNapCount(days: readonly DailySleepWindows[], todayDate: string, isSickDate: (date: string) => boolean = () => false): number | null {
  const counts = days
    .filter((day) => day.date < todayDate && !isSickDate(day.date))
    .slice(-COUNT_LOOKBACK_DAYS)
    .map((day) => day.napCount)
    .filter((count) => count > 0);
  if (counts.length < MIN_COUNT_DAYS) return null;
  return Math.round(percentile(counts, 0.5) as number);
}

/**
 * How long this daytime nap should run so the day ends inside the age guide's
 * daytime total. What is left of the guide (min and max, less today's naps
 * before this one) is shared between this nap and the naps he usually still
 * has today, in proportion to his usual length for each, and the top is capped
 * at NAP_TARGET_CAP_MS. Null for night sleep, bedtime, or before morning wake.
 */
export function napTarget(input: {
  sessions: readonly DailyNapSession[];
  sleepStartedAt: number;
  guide: { minMs: number; maxMs: number; napCount: number } | null;
  /** 1 for the first nap of the day. */
  napIndex: number;
  /** His usual naps a day (usualNapCount), or null to use the guide's count. */
  usualCount: number | null;
  /** His usual nap lengths by nap of the day (calculateNapLengthZones). */
  napLengths: Partial<Record<number, NapZone>>;
}): NapTarget | null {
  const { sessions, sleepStartedAt, guide, napIndex, usualCount, napLengths } = input;
  if (!guide || !Number.isFinite(sleepStartedAt)) return null;
  const hour = new Date(sleepStartedAt + SGT_OFFSET_MS).getUTCHours();
  if (hour < NIGHT_ENDS_HOUR || hour >= BEDTIME_HOUR) return null;

  // Today's daytime naps up to the moment this one began.
  const before = calculateDailyNaps(sessions, sleepStartedAt);
  if (before.waitingForMorningWake) return null;
  const highBudget = guide.maxMs - before.totalMs;
  if (highBudget <= 0) return { kind: "done" };
  const lowBudget = Math.max(0, guide.minMs - before.totalMs);

  // This nap and the ones he usually still has today (at least this one).
  const count = usualCount ?? guide.napCount;
  const napsLeft = Math.max(1, count - napIndex + 1);
  const weights = Array.from({ length: napsLeft }, (_, k) => napLengths[Math.min(napIndex + k, LAST_NAP_INDEX)]?.medianMs ?? null);
  const share = weights.every((weight) => weight != null && weight > 0)
    ? (weights[0] as number) / weights.reduce<number>((sum, weight) => sum + (weight as number), 0)
    : 1 / napsLeft;

  const toMs = Math.min(highBudget * share, NAP_TARGET_CAP_MS);
  const fromMs = Math.min(lowBudget * share, toMs);
  const behind = lowBudget * share > NAP_TARGET_CAP_MS;
  return { kind: "target", fromMs: Math.round(fromMs / MINUTE_MS) * MINUTE_MS, toMs: Math.round(toMs / MINUTE_MS) * MINUTE_MS, behind, minMs: guide.minMs };
}
