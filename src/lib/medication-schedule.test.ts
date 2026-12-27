import assert from "node:assert/strict";
import test from "node:test";

import {
  nextScheduledDose,
  parseScheduleTimes,
  scheduleDoseSummary,
  scheduleTimesValidationError,
} from "./medication-schedule";

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+08:00`);
const NEB = [
  { time: "20:00", dose: "Atrovent 1 ml + Pulmicort 1 ampoule" },
  { time: "08:00", dose: "Atrovent 1 ml + Pulmicort 1 ampoule" },
  { time: "12:00", dose: "Atrovent 1 ml + saline 2 ml" },
  { time: "16:00", dose: "Atrovent 1 ml + saline 2 ml" },
];
const CREATED = at("2026-12-27", "07:00");

test("each set time carries its own dose and the next one follows the last dose", () => {
  const afterMorning = nextScheduledDose(NEB, at("2026-12-28", "08:05"), CREATED, at("2026-12-28", "09:00"));
  assert.deepEqual(afterMorning, { dueAt: at("2026-12-28", "12:00"), time: "12:00", dose: "Atrovent 1 ml + saline 2 ml" });
  const afterNoon = nextScheduledDose(NEB, at("2026-12-28", "12:10"), CREATED, at("2026-12-28", "13:00"));
  assert.equal(afterNoon?.time, "16:00");
});

test("nothing is due overnight once the 20:00 dose is in", () => {
  const night = nextScheduledDose(NEB, at("2026-12-28", "20:15"), CREATED, at("2026-12-29", "02:00"));
  assert.equal(night?.dueAt, at("2026-12-29", "08:00"));
  assert.equal(night?.dose, "Atrovent 1 ml + Pulmicort 1 ampoule");
});

test("a missed time stays due, and only the latest missed time", () => {
  const missed = nextScheduledDose(NEB, at("2026-12-28", "08:00"), CREATED, at("2026-12-28", "17:00"));
  assert.equal(missed?.dueAt, at("2026-12-28", "16:00"), "12:00 is not chased once 16:00 has passed");
  const lateNoon = nextScheduledDose(NEB, at("2026-12-28", "08:00"), CREATED, at("2026-12-28", "12:40"));
  assert.equal(lateNoon?.dueAt, at("2026-12-28", "12:00"));
});

test("a dose up to an hour early counts for that time; a late dose still counts for its time", () => {
  assert.equal(nextScheduledDose(NEB, at("2026-12-28", "11:10"), CREATED, at("2026-12-28", "11:20"))?.time, "16:00");
  assert.equal(nextScheduledDose(NEB, at("2026-12-28", "10:30"), CREATED, at("2026-12-28", "11:20"))?.time, "12:00");
  assert.equal(nextScheduledDose(NEB, at("2026-12-28", "14:30"), CREATED, at("2026-12-28", "14:40"))?.time, "16:00");
});

test("a new medicine with no dose owes the time it was added near, not older ones", () => {
  assert.equal(nextScheduledDose(NEB, null, at("2026-12-27", "21:30"), at("2026-12-27", "21:31"))?.dueAt, at("2026-12-28", "08:00"));
  assert.equal(nextScheduledDose(NEB, null, at("2026-12-27", "20:20"), at("2026-12-27", "20:21"))?.dueAt, at("2026-12-27", "20:00"));
});

test("parsing, validation and the summary dose", () => {
  assert.deepEqual(parseScheduleTimes(JSON.stringify(NEB))?.map((slot) => slot.time), ["08:00", "12:00", "16:00", "20:00"]);
  assert.equal(parseScheduleTimes(null), null);
  assert.equal(parseScheduleTimes("[]"), null);
  assert.equal(parseScheduleTimes([{ time: "8:00", dose: "x" }]), null);
  assert.equal(scheduleTimesValidationError(NEB), null);
  assert.equal(scheduleTimesValidationError([]), "Add at least one time.");
  assert.equal(scheduleTimesValidationError([{ time: "08:00", dose: " " }]), "Enter the dose for 08:00.");
  assert.equal(scheduleTimesValidationError([{ time: "08:00", dose: "a" }, { time: "08:00", dose: "b" }]), "Each time can only be listed once.");
  assert.equal(scheduleDoseSummary(NEB), "Atrovent 1 ml + Pulmicort 1 ampoule / Atrovent 1 ml + saline 2 ml");
});
