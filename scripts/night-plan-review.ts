/**
 * Morning brief: last finished night against the bedtime night-plan targets, plus tonight's targets.
 * Reads JSON on stdin: { now, activities: [{t,e,type,d}], weights: [{at,g}], sick: [{s,e}] } (prod, read-only export
 * by ~/projects/mcphee/milk-analysis/night-feeds/last_night.py). Prints one line. Same engine as the dashboard.
 */
import { readFileSync } from "node:fs";
import { bottleVolumes, parseActivityDetails } from "../src/lib/milk-volumes";
import { computeNightPlan, nightPlanReviewText, nightPlanTonightText } from "../src/lib/night-plan";
import { feedsInNight, nightSleepWindows } from "../src/lib/sleep-blips";

type Row = { t: number; e: number | null; type: string; d: unknown };
const input = JSON.parse(readFileSync(0, "utf8")) as { now: number; activities: Row[]; weights: { at: number; g: number }[]; sick: { s: number; e: number | null }[] };
const sleeps = input.activities.filter((a) => a.type === "sleep").map((a) => ({ startedAt: Number(a.t), endedAt: a.e == null ? null : Number(a.e) }));
const feeds = input.activities.filter((a) => a.type === "bottlefeed" || a.type === "breastfeed").map((a) => {
  const v = bottleVolumes(parseActivityDetails(a.d));
  return { startedAt: Number(a.t), amountMl: a.type === "breastfeed" ? 0 : v.breastmilkMl + v.formulaMl };
});
const weights = input.weights.map((w) => ({ measuredAt: Number(w.at), weightG: Number(w.g) }));
const sickAt = (ms: number) => input.sick.some((ep) => ep.s <= ms && (ep.e == null || ep.e > ms));
const now = input.now;

const last = nightSleepWindows(sleeps, now).find((night) => night.endedAt != null);
const parts: string[] = [];
if (last) {
  const bedPlan = computeNightPlan({ sleeps, feeds, weights, isSick: sickAt(last.startedAt), now: last.startedAt });
  parts.push(nightPlanReviewText(bedPlan, feedsInNight(feeds, last, now)));
}
const tonight = computeNightPlan({ sleeps, feeds, weights, isSick: sickAt(now), now });
const text = tonight.status === "ready" ? nightPlanTonightText(tonight) : "";
if (tonight.status === "ready") parts.push(text ? `Tonight: ${text}.` : "Tonight: no feeds to shrink.");
else if (!parts[0]?.includes("paused")) parts.push(tonight.status === "paused" ? `Tonight paused (${tonight.reason}).` : "Tonight: needs 4 logged nights.");
console.log(parts.join(" "));
