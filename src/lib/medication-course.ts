// Course progress (B, 31 Dec 2026): which day of a medicine we are on, and how
// many of its doses are done ("16/20" for a 5-day nebuliser at 4 times a day).
// Day 1 is the SGT calendar day of the first logged dose. A medicine may carry
// a course length in days; only those show progress (others would all read
// "Day 1" as noise). Times are SGT.

export const MAX_COURSE_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;
const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

function sgtDayNumber(timestamp: number): number {
  return Math.floor((timestamp + SGT_OFFSET_MS) / DAY_MS);
}

export type CourseMedication = {
  asNeeded: boolean;
  minIntervalHours: number | null;
  scheduleTimes?: readonly { time: string }[] | null;
  courseDays?: number | null;
};

/** Doses a day for a scheduled medicine: its set times, or 24 h / Every. Null for as-needed. */
export function dosesPerDay(med: CourseMedication): number | null {
  if (med.scheduleTimes?.length) return med.scheduleTimes.length;
  // Longer than daily (every 48 h) has no whole doses a day; such courses count days only.
  if (med.asNeeded || med.minIntervalHours == null || med.minIntervalHours <= 0 || med.minIntervalHours > 24) return null;
  const perDay = Math.round(24 / med.minIntervalHours);
  return perDay >= 1 ? perDay : null;
}

/** A dose up to this long before a set time counts for that time (as in medication-schedule). */
const SLOT_EARLY_MS = 60 * 60 * 1000;

/**
 * Set times on day 1 that came before the first logged dose (B, 31 Dec 2026):
 * a 5-day course at 08/12/16/20 started with the 20:00 dose skips 3 times, so
 * it still ends on day 5. Interval medicines (an antibiotic every 12 h) count
 * only the doses given, so a late start never cuts a course short.
 */
export function setTimesBeforeFirstDose(slots: readonly { time: string }[] | null | undefined, first: number | null): number {
  if (!slots?.length || first == null) return 0;
  const date = new Date(first + SGT_OFFSET_MS).toISOString().slice(0, 10);
  const times = slots.map((slot) => slot.time).sort();
  let owner = -1;
  times.forEach((time, index) => {
    if (Date.parse(`${date}T${time}:00+08:00`) - SLOT_EARLY_MS <= first) owner = index;
  });
  return Math.max(0, owner);
}

export type MedicationCourse = {
  /** 1 on the day of the first dose; null before any dose. */
  day: number | null;
  courseDays: number;
  /** Doses done: logged, plus set times on day 1 before the first dose. */
  given: number;
  /** Doses in the whole course (courseDays × doses a day); null without both. */
  totalDoses: number | null;
  /** Every dose of the course is given (or, with no dose total, the last day has passed). */
  finished: boolean;
};

/** Null for an open-ended medicine (no course length). */
export function medicationCourse(
  med: CourseMedication,
  doses: readonly { givenAt: number }[],
  now: number,
): MedicationCourse | null {
  let first: number | null = null;
  for (const dose of doses) if (first == null || dose.givenAt < first) first = dose.givenAt;
  return medicationCourseFromCount(med, doses.length, first, now);
}

/** The same from a dose count and the first dose time (the push route reads only those). */
export function medicationCourseFromCount(
  med: CourseMedication,
  given: number,
  first: number | null,
  now: number,
): MedicationCourse | null {
  const courseDays = med.courseDays != null && med.courseDays > 0 ? med.courseDays : null;
  if (courseDays == null) return null;
  const day = first == null ? null : Math.max(1, sgtDayNumber(now) - sgtDayNumber(first) + 1);
  const perDay = dosesPerDay(med);
  const totalDoses = courseDays != null && perDay != null ? courseDays * perDay : null;
  const done = given + setTimesBeforeFirstDose(med.scheduleTimes, first);
  const finished = totalDoses != null
    ? done >= totalDoses
    : day != null && day > courseDays;
  return { day, courseDays, given: done, totalDoses, finished };
}

/** "Day 5 of 5 · 16/20", "Day 6 · 17/20", "Course done · 20/20"; null for open-ended medicines. */
export function medicationCourseLabel(course: MedicationCourse | null): string | null {
  if (!course) return null;
  const count = course.totalDoses != null ? `${course.given}/${course.totalDoses}` : null;
  if (course.finished) {
    return ["Course done", count ?? `${course.courseDays} ${course.courseDays === 1 ? "day" : "days"}`].join(" · ");
  }
  const day = course.day == null
    ? null
    : course.day <= course.courseDays ? `Day ${course.day} of ${course.courseDays}` : `Day ${course.day}`;
  const parts = [day, count].filter(Boolean);
  if (parts.length === 0) return `${course.courseDays}-day course`;
  return parts.join(" · ");
}

/** Whole days 1..MAX_COURSE_DAYS, or null when blank. Undefined when invalid. */
export function parseCourseDays(value: unknown): number | null | undefined {
  if (value == null) return null;
  if (typeof value === "string" && !value.trim()) return null;
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > MAX_COURSE_DAYS) return undefined;
  return number;
}

export function courseDaysValidationError(value: string | undefined): string | null {
  return parseCourseDays(value ?? "") === undefined ? `Course length is a whole number of days, 1–${MAX_COURSE_DAYS}.` : null;
}
