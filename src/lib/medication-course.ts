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
  scheduleTimes?: readonly unknown[] | null;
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

export type MedicationCourse = {
  /** 1 on the day of the first dose; null before any dose. */
  day: number | null;
  courseDays: number;
  /** Doses logged so far. */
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
  const finished = totalDoses != null
    ? given >= totalDoses
    : day != null && day > courseDays;
  return { day, courseDays, given, totalDoses, finished };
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
