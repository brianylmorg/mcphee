// Set-times medication schedules (B, 27 Dec 2026): a medicine given at fixed
// clock times, each with its own dose, e.g. a nebuliser at 08:00 / 12:00 /
// 16:00 / 20:00 that alternates Pulmicort and saline. Times are SGT.

export type ScheduleSlot = { time: string; dose: string };

export const MAX_SCHEDULE_SLOTS = 12;
export const MAX_SLOT_DOSE_LENGTH = 120;
/** A dose given up to this long before a set time counts for that time. */
export const SLOT_EARLY_MS = 60 * 60 * 1000;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SGT_OFFSET_MS = 8 * 60 * MINUTE_MS;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isScheduleTime(value: unknown): value is string {
  return typeof value === "string" && TIME_PATTERN.test(value);
}

/** Reads stored or submitted slots; null when the value is not a usable schedule. */
export function parseScheduleTimes(value: unknown): ScheduleSlot[] | null {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  const slots = parsed.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const dose = typeof row.dose === "string" ? row.dose.trim() : "";
    return isScheduleTime(row.time) && dose ? [{ time: row.time, dose }] : [];
  });
  return slots.length ? sortSlots(slots) : null;
}

export function sortSlots(slots: readonly ScheduleSlot[]): ScheduleSlot[] {
  return [...slots].sort((a, b) => a.time.localeCompare(b.time));
}

/** A user-facing message when the slots can't be saved, else null. */
export function scheduleTimesValidationError(slots: readonly { time: string; dose: string }[]): string | null {
  if (slots.length === 0) return "Add at least one time.";
  if (slots.length > MAX_SCHEDULE_SLOTS) return `Use at most ${MAX_SCHEDULE_SLOTS} times.`;
  for (const slot of slots) {
    if (!isScheduleTime(slot.time)) return "Enter each time as HH:MM.";
    if (!slot.dose.trim()) return `Enter the dose for ${slot.time}.`;
    if (slot.dose.trim().length > MAX_SLOT_DOSE_LENGTH) return `The dose for ${slot.time} is too long.`;
  }
  if (new Set(slots.map((slot) => slot.time)).size !== slots.length) return "Each time can only be listed once.";
  return null;
}

/** The summary dose text saved for a set-times medicine: its distinct doses. */
export function scheduleDoseSummary(slots: readonly ScheduleSlot[], maxLength = MAX_SLOT_DOSE_LENGTH): string {
  const distinct = Array.from(new Set(slots.map((slot) => slot.dose.trim()).filter(Boolean)));
  const text = distinct.join(" / ");
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

export function scheduleTimesLabel(slots: readonly ScheduleSlot[]): string {
  return slots.map((slot) => slot.time).join(" · ");
}

function sgtDateKey(timestamp: number): string {
  return new Date(timestamp + SGT_OFFSET_MS).toISOString().slice(0, 10);
}

function occurrenceAt(date: string, time: string): number {
  return Date.parse(`${date}T${time}:00+08:00`);
}

export type ScheduledDose = { dueAt: number; time: string; dose: string };

/**
 * The set time that is due next.
 * - Each time "owns" doses from 1 h before it until 1 h before the next time.
 * - Once a dose is logged, earlier missed times are not chased; the time after it is due.
 * - With no dose for the latest past time, that time stays due (overdue) until a dose is logged.
 * - A medicine added more than 1 h after a time does not owe that time.
 */
export function nextScheduledDose(
  slots: readonly ScheduleSlot[],
  latestGivenAt: number | null,
  createdAt: number,
  now: number,
): ScheduledDose | null {
  if (slots.length === 0) return null;
  const sorted = sortSlots(slots);
  const today = sgtDateKey(now);
  const occurrences: ScheduledDose[] = [];
  for (let offset = -2; offset <= 2; offset += 1) {
    const date = sgtDateKey(occurrenceAt(today, "12:00") + offset * DAY_MS);
    for (const slot of sorted) occurrences.push({ dueAt: occurrenceAt(date, slot.time), time: slot.time, dose: slot.dose });
  }

  let start = 0;
  for (let index = 0; index < occurrences.length; index += 1) {
    if (occurrences[index].dueAt <= now) start = index;
  }
  if (latestGivenAt != null) {
    let latestIndex = -1;
    for (let index = 0; index < occurrences.length; index += 1) {
      if (occurrences[index].dueAt - SLOT_EARLY_MS <= latestGivenAt) latestIndex = index;
    }
    if (latestIndex >= start) start = latestIndex + 1;
  }
  const candidate = occurrences[start];
  if (candidate && candidate.dueAt <= now && createdAt > candidate.dueAt + SLOT_EARLY_MS
    && (latestGivenAt == null || latestGivenAt < candidate.dueAt - SLOT_EARLY_MS)) {
    start += 1;
  }
  return occurrences[Math.min(start, occurrences.length - 1)] ?? null;
}
