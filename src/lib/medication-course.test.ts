import assert from "node:assert/strict";
import test from "node:test";

import { courseDaysValidationError, dosesPerDay, medicationCourse, medicationCourseLabel, parseCourseDays } from "./medication-course";

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+08:00`);
const SLOTS = ["08:00", "12:00", "16:00", "20:00"].map((time) => ({ time, dose: "x" }));
const neb = { asNeeded: false, minIntervalHours: null, scheduleTimes: SLOTS, courseDays: 5 };
const doseTimes = (dates: string[], times: string[]) => dates.flatMap((date) => times.map((time) => ({ givenAt: at(date, time) })));

test("doses a day come from set times or 24 h / Every", () => {
  assert.equal(dosesPerDay(neb), 4);
  assert.equal(dosesPerDay({ asNeeded: false, minIntervalHours: 12 }), 2);
  assert.equal(dosesPerDay({ asNeeded: false, minIntervalHours: 8 }), 3);
  assert.equal(dosesPerDay({ asNeeded: true, minIntervalHours: 4 }), null);
  assert.equal(dosesPerDay({ asNeeded: false, minIntervalHours: 48 }), null);
});

test("B's example: 5-day nebuliser, first of four doses done on the last day", () => {
  const doses = [
    ...doseTimes(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"], ["08:00", "12:00", "16:00", "20:00"]),
    { givenAt: at("2026-12-31", "08:05") },
  ];
  const course = medicationCourse(neb, doses, at("2026-12-31", "09:00"));
  assert.deepEqual(course, { day: 5, courseDays: 5, given: 17, totalDoses: 20, finished: false });
  assert.equal(medicationCourseLabel(course), "Day 5 of 5 · 17/20");
  assert.equal(medicationCourseLabel(medicationCourse(neb, doses.slice(0, 16), at("2026-12-31", "07:00"))), "Day 5 of 5 · 16/20");
});

test("the course is done when every dose is given", () => {
  const doses = doseTimes(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"], ["08:00", "12:00", "16:00", "20:00"]);
  const course = medicationCourse(neb, doses, at("2026-12-31", "20:30"));
  assert.equal(course?.finished, true);
  assert.equal(medicationCourseLabel(course), "Course done · 20/20");
});

test("a course started mid-day runs past its last day until the doses are done", () => {
  // First dose at 20:00 on day 1: 1 + 4×4 = 17 by the end of day 5.
  const doses = [{ givenAt: at("2026-12-27", "20:34") }, ...doseTimes(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"], ["08:00", "12:00", "16:00", "20:00"])];
  const course = medicationCourse(neb, doses, at("2027-01-01", "09:00"));
  assert.equal(course?.finished, false);
  assert.equal(medicationCourseLabel(course), "Day 6 · 17/20");
});

test("day 1 is the SGT calendar day of the first dose", () => {
  const med = { asNeeded: false, minIntervalHours: 12, courseDays: 7 };
  assert.equal(medicationCourse(med, [{ givenAt: at("2026-12-27", "22:54") }], at("2026-12-27", "23:59"))?.day, 1);
  assert.equal(medicationCourse(med, [{ givenAt: at("2026-12-27", "22:54") }], at("2026-12-28", "00:01"))?.day, 2);
  // 07:30 SGT on 28 Dec is still 27 Dec in UTC.
  assert.equal(medicationCourse(med, [{ givenAt: at("2026-12-27", "20:00") }], at("2026-12-28", "07:30"))?.day, 2);
});

test("open-ended medicines show nothing", () => {
  const med = { asNeeded: false, minIntervalHours: 12, courseDays: null };
  assert.equal(medicationCourse(med, [{ givenAt: at("2026-12-27", "22:54") }], at("2026-12-31", "09:00")), null);
});

test("as-needed with a course length finishes by days", () => {
  const med = { asNeeded: true, minIntervalHours: null, courseDays: 3 };
  const doses = [{ givenAt: at("2026-12-27", "22:55") }];
  assert.equal(medicationCourseLabel(medicationCourse(med, doses, at("2026-12-29", "23:00"))), "Day 3 of 3");
  assert.equal(medicationCourseLabel(medicationCourse(med, doses, at("2026-12-30", "08:00"))), "Course done · 3 days");
});

test("before the first dose", () => {
  assert.equal(medicationCourse({ asNeeded: false, minIntervalHours: 12 }, [], at("2026-12-31", "09:00")), null);
  assert.equal(medicationCourseLabel(medicationCourse(neb, [], at("2026-12-31", "09:00"))), "0/20");
  assert.equal(medicationCourseLabel(medicationCourse({ asNeeded: true, minIntervalHours: null, courseDays: 3 }, [], 0)), "3-day course");
  assert.equal(medicationCourseLabel(null), null);
});

test("course days parse as whole days 1-90 or blank", () => {
  assert.equal(parseCourseDays(""), null);
  assert.equal(parseCourseDays("  "), null);
  assert.equal(parseCourseDays(null), null);
  assert.equal(parseCourseDays("7"), 7);
  assert.equal(parseCourseDays(14), 14);
  assert.equal(parseCourseDays("0"), undefined);
  assert.equal(parseCourseDays("2.5"), undefined);
  assert.equal(parseCourseDays("91"), undefined);
  assert.equal(parseCourseDays("abc"), undefined);
  assert.equal(courseDaysValidationError("7"), null);
  assert.match(courseDaysValidationError("0") ?? "", /whole number/);
});
