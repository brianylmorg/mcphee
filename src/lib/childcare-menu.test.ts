import assert from "node:assert/strict";
import test from "node:test";
import { childcareMenuDish } from "./childcare-menu";
import type { SolidsMeal } from "./solids";

const sgt = (iso: string) => Date.parse(iso + "+08:00");
const birth = sgt("2026-03-30T00:00:00");
const dish = (date: string, meal: SolidsMeal, birthDate: number | null = birth) => childcareMenuDish(sgt(date), meal, birthDate);

test("childcare menu follows SGT weekday, alternating week and age column", () => {
  assert.equal(dish("2026-12-16T12:00:00", "lunch"), "cream of potato, fish & carrot soup");
  assert.equal(dish("2026-12-21T15:00:00", "tea"), "cauliflower & potato puree");
  assert.equal(dish("2026-12-23T12:00:00", "lunch"), "brown rice porridge with fish, potatoes & wolfberries");
  assert.equal(dish("2026-10-28T15:00:00", "tea"), "pumpkin puree");
  assert.equal(dish("2026-12-19T12:00:00", "lunch"), null);
  assert.equal(dish("2026-12-16T12:00:00", "lunch", null), null);
  assert.equal(dish("2026-12-16T12:00:00", "dinner"), null);
  assert.equal(dish("2027-02-05T09:00:00", "breakfast"), "honeydew puree");
  assert.equal(dish("2027-02-03T12:00:00", "lunch"), "brown rice porridge with fish, potatoes & wolfberries");
  assert.equal(dish("2027-11-01T12:00:00", "lunch"), null);
});
