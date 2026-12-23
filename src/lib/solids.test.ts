import assert from "node:assert/strict";
import test from "node:test";

import {
  allergenProgress, foodProgress, frequentFoods, importedActivityToSave, matchFoods, mealForTime, parseSolidsNote,
  sanitizeSolidsDetails, solidsDaySummary, solidsDisplay, type SolidsEntry,
} from "./solids";
import { validateActivityInput } from "./activity-input";

const sgt = (iso: string) => Date.parse(iso + "+08:00");
const DAY = 24 * 60 * 60 * 1000;

test("matchFoods prefers longer names and splits dishes into ingredients", () => {
  assert.deepEqual(matchFoods("brown rice porridge with fish, potatoes & wolfberries"), ["brownrice", "fish", "potato", "wolfberry"]);
  assert.deepEqual(matchFoods("sweet potato rice cereal"), ["sweetpotato", "rice"]);
  assert.deepEqual(matchFoods("steamed bean curd with minced chicken"), ["tofu", "chicken"]);
  assert.deepEqual(matchFoods("oatmeal with fruits"), ["oats"]);
  assert.deepEqual(matchFoods("apple & pear puree"), ["apple", "pear"]);
  assert.deepEqual(matchFoods("egg omelette, watermelon"), ["egg", "watermelon"]);
  assert.deepEqual(matchFoods("pearl"), []);
});

test("parseSolidsNote reads childcare notes with servings, dish and remarks", () => {
  const at = sgt("2026-12-09T15:00:00");
  assert.deepEqual(parseSolidsNote("Solids: Tea Break, 0.25 Serving - pumpkin puree. Remarks: 5 spoonful only", at), {
    foods: ["pumpkin"], meal: "tea", servings: 0.25, source: "childcare",
    importText: "Solids: Tea Break, 0.25 Serving - pumpkin puree. Remarks: 5 spoonful only",
    dish: "pumpkin puree", texture: "puree", notes: "5 spoonful only",
  });
  const noDash = parseSolidsNote("Solids: Breakfast, 0.25 Serving- banana puree", at)!;
  assert.equal(noDash.dish, "banana puree");
  const noise = parseSolidsNote("Solids: Breakfast, 0.25 Serving YY. Diaper", at)!;
  assert.equal(noise.dish, undefined);
  assert.deepEqual(noise.foods, []);
  assert.equal(noise.meal, "breakfast");
});

test("parseSolidsNote reads home notes and BLW notes, meal from the time", () => {
  const home = parseSolidsNote("Solids: scallop and spinach porridge", sgt("2026-12-06T19:36:00"))!;
  assert.equal(home.meal, "dinner");
  assert.equal(home.source, "home");
  assert.deepEqual(home.foods, ["scallop", "spinach"]);
  const blw = parseSolidsNote("BLW half banana, eat half of half", sgt("2026-11-26T11:36:00"))!;
  assert.equal(blw.texture, "finger");
  assert.deepEqual(blw.foods, ["banana"]);
  assert.equal(blw.meal, "lunch");
  assert.equal(parseSolidsNote("Vomitted while eating rice cracker", 0), null);
  assert.equal(parseSolidsNote("Paracetamol 3.5ml", 0), null);
});

test("mealForTime uses SGT boundaries", () => {
  assert.equal(mealForTime(sgt("2026-12-01T10:29:00")), "breakfast");
  assert.equal(mealForTime(sgt("2026-12-01T10:30:00")), "lunch");
  assert.equal(mealForTime(sgt("2026-12-01T13:30:00")), "tea");
  assert.equal(mealForTime(sgt("2026-12-01T16:30:00")), "dinner");
});

test("sanitizeSolidsDetails normalizes foods and rejects bad values", () => {
  const ok = sanitizeSolidsDetails({ meal: "lunch", foods: ["Sweet Potato", "sweetpotato", "Dragon fruit", " Mee Pok "], response: "", reactions: [] });
  assert.deepEqual(ok, { details: { foods: ["sweetpotato", "dragonfruit", "mee pok"], meal: "lunch" } });
  assert.deepEqual(sanitizeSolidsDetails({ foods: [] }), { error: "Add at least one food" });
  assert.deepEqual(sanitizeSolidsDetails({ foods: ["egg"], meal: "brunch" }), { error: "Invalid meal" });
  assert.deepEqual(sanitizeSolidsDetails({ foods: ["egg"], reactions: ["sneeze"] }), { error: "Invalid reaction" });
});

const entry = (id: string, iso: string, foods: string[], extra: Partial<SolidsEntry["details"]> = {}): SolidsEntry =>
  ({ id, startedAt: sgt(iso), details: { foods, ...extra } });

test("foodProgress counts every offer, refusals and stages", () => {
  const entries = [
    ...[1, 2, 3, 4, 5].map((n) => entry(`a${n}`, `2026-12-0${n}T08:00:00`, ["apple"])),
    entry("b1", "2026-12-01T12:00:00", ["broccoli"], { response: "refused" }),
    entry("b2", "2026-12-02T12:00:00", ["broccoli"], { response: "refused" }),
    entry("c1", "2026-12-03T12:00:00", ["mee pok"]),
  ];
  const rows = new Map(foodProgress(entries).map((row) => [row.id, row]));
  assert.equal(rows.get("apple")!.stage, "regular");
  assert.equal(rows.get("apple")!.offers, 5);
  assert.equal(rows.get("broccoli")!.stage, "learning");
  assert.equal(rows.get("broccoli")!.refusals, 2);
  assert.equal(rows.get("pear")!.stage, "new");
  assert.equal(rows.get("mee pok")!.custom, true);
  assert.equal(rows.get("mee pok")!.stage, "tasted");
});

test("allergenProgress flags keep-in after 7 days and reactions", () => {
  const now = sgt("2026-12-11T12:00:00");
  const entries = [
    entry("e", "2026-12-01T08:00:00", ["egg"]),
    entry("f", "2026-12-10T08:00:00", ["salmon"]),
    entry("s", "2026-12-02T08:00:00", ["prawn"], { reactions: ["rash"] }),
  ];
  const rows = new Map(allergenProgress(entries, now).map((row) => [row.allergen, row]));
  assert.equal(rows.get("egg")!.keepInDue, true);
  assert.equal(rows.get("fish")!.keepInDue, false);
  assert.equal(rows.get("shellfish")!.reaction, true);
  assert.equal(rows.get("shellfish")!.keepInDue, false);
  assert.equal(rows.get("peanut")!.firstAt, null);
});

test("solidsDaySummary groups by meal, counts iron meals and new foods", () => {
  const entries = [
    entry("old", "2026-12-10T08:00:00", ["apple"]),
    entry("b", "2026-12-11T08:00:00", ["apple", "oats"], { meal: "breakfast" }),
    entry("l", "2026-12-11T11:00:00", ["fish", "carrot"], { meal: "lunch" }),
  ];
  const day = solidsDaySummary(entries, sgt("2026-12-11T00:00:00"));
  assert.deepEqual(day.meals.map((m) => m.meal), ["breakfast", "lunch"]);
  assert.equal(day.ironMeals, 1);
  assert.deepEqual(day.newFoods, ["oats", "fish", "carrot"]);
  assert.equal(solidsDaySummary(entries, sgt("2026-12-11T00:00:00") + DAY).entries.length, 0);
  assert.deepEqual(frequentFoods(entries, 1), ["apple"]);
});

test("solidsDisplay builds a diary line", () => {
  assert.deepEqual(solidsDisplay({ meal: "tea", foods: ["pumpkin"], dish: "pumpkin puree", servings: 0.25, source: "childcare" }),
    { title: "Solids · Tea", subcategory: "pumpkin puree", quantity: "¼ serving" });
  assert.deepEqual(solidsDisplay({ meal: "dinner", foods: ["egg", "broccoli"], amount: "most", response: "loved" }),
    { title: "Solids · Dinner", subcategory: "Egg, Broccoli · Loved it", quantity: "Most" });
});

test("importedActivityToSave turns staged solids notes into solids rows only", () => {
  const at = sgt("2026-12-16T11:00:00");
  const saved = importedActivityToSave({ type: "note", startedAt: at, details: { notes: "Solids: Lunch, 1 Serving" } });
  assert.equal(saved.type, "solids");
  assert.equal(saved.details.meal, "lunch");
  assert.equal(saved.details.importText, "Solids: Lunch, 1 Serving");
  assert.equal(saved.details.source, "childcare");
  assert.deepEqual(saved.details.foods, []);
  const birthDate = sgt("2026-03-30T00:00:00");
  const filled = importedActivityToSave({ type: "note", startedAt: at, details: { notes: "Solids: Lunch, 1 Serving" } }, birthDate);
  assert.equal(filled.details.dish, "cream of potato, fish & carrot soup");
  assert.deepEqual(filled.details.foods, ["potato", "fish", "carrot"]);
  assert.equal(filled.details.importText, "Solids: Lunch, 1 Serving");
  const explicit = importedActivityToSave({ type: "note", startedAt: at, details: { notes: "Solids: Tea Break, 0.25 Serving - pumpkin puree" } }, birthDate);
  assert.equal(explicit.details.dish, "pumpkin puree");
  const care = importedActivityToSave({ type: "note", startedAt: at, details: { notes: "Slept well" } });
  assert.deepEqual(care, { type: "note", details: { notes: "Slept well" } });
  const feed = importedActivityToSave({ type: "bottlefeed", startedAt: at, details: { amount: 120 } });
  assert.equal(feed.type, "bottlefeed");
});

test("validateActivityInput accepts solids and stores sanitized details", () => {
  const body: Record<string, unknown> = { babyId: "b", type: "solids", startedAt: 1000, details: { foods: ["Egg"], meal: "dinner", texture: "finger" } };
  assert.equal(validateActivityInput(body, 2000), null);
  assert.deepEqual(body.details, { foods: ["egg"], meal: "dinner", texture: "finger" });
  assert.equal(validateActivityInput({ babyId: "b", type: "solids", startedAt: 1000, details: { foods: [] } }, 2000), "Add at least one food");
  assert.equal(validateActivityInput({ babyId: "b", type: "solids", startedAt: 10 * 60_000, details: { foods: ["egg"] } }, 1000), "startedAt cannot be in the future");
});

test("parseSolidsNote tolerates OCR punctuation after the prefix", () => {
  assert.equal(parseSolidsNote("Solids: . Lunch, 1 Serving", sgt("2026-12-11T11:00:00"))!.meal, "lunch");
});
