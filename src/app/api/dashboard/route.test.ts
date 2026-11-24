import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createClient, type Client } from "@libsql/client";
import { NextRequest } from "next/server";

import { GET as getDashboard } from "./route";
import { GET as legacyDashboard } from "./__fixtures__/legacy-dashboard";
import { GET as runMigrations } from "@/app/api/admin/migrate/route";
import { POST as postActivity } from "@/app/api/activities/route";
import { POST as startTimer } from "@/app/api/active-timers/route";
import {
  DASHBOARD_VERSION_TABLES,
  isDashboardVersionSchemaReady,
} from "@/db/dashboard-version-schema";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const sgt = (date: string, time = "12:00") => Date.parse(`${date}T${time}:00+08:00`);
// Fixed clock for the fixture: mid-afternoon in Singapore.
const NOW = sgt("2026-10-20", "15:00");

// `ifNoneMatch` is the client's stored tag, sent the way the app sends it (the
// X-Dashboard-Tag header, since Vercel drops If-None-Match). `standard: true`
// sends it as If-None-Match instead, which still works off Vercel.
function dashboardRequest(opts: { household?: string; ifNoneMatch?: string | null; standard?: boolean } = {}) {
  const headers = new Headers({ cookie: `mcphee_hh=${opts.household ?? "house-1"}; mcphee_user=user-1` });
  if (opts.ifNoneMatch) headers.set(opts.standard ? "if-none-match" : "x-dashboard-tag", opts.ifNoneMatch);
  return new NextRequest("http://localhost/api/dashboard", { headers });
}

function jsonRequest(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { cookie: "mcphee_hh=house-1; mcphee_user=user-1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function openDb(t: TestContext, opts: { migrate?: boolean } = {}) {
  const saved = {
    url: process.env.TURSO_DATABASE_URL,
    token: process.env.TURSO_AUTH_TOKEN,
    key: process.env.MIGRATION_KEY,
  };
  const path = `${process.env.MCPHEE_TEST_DB_DIR ?? "/tmp"}/mcphee-dashboard-${process.pid}-${Math.random().toString(36).slice(2)}.db`;
  process.env.TURSO_DATABASE_URL = `file:${path}`;
  delete process.env.TURSO_AUTH_TOKEN;
  process.env.MIGRATION_KEY = "test-key";
  const client = createClient({ url: `file:${path}` });
  t.after(() => {
    client.close();
    for (const [name, value] of [["TURSO_DATABASE_URL", saved.url], ["TURSO_AUTH_TOKEN", saved.token], ["MIGRATION_KEY", saved.key]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  if (opts.migrate !== false) await migrate();
  return client;
}

async function migrate() {
  const response = await runMigrations(new NextRequest("http://localhost/api/admin/migrate?key=test-key"));
  assert.equal(response.status, 200, await response.clone().text());
}

async function insertActivity(
  client: Client,
  row: { id: string; baby?: string; type: string; at: number; ended?: number | null; details?: unknown; createdBy?: string },
) {
  await client.execute({
    sql: `INSERT INTO activities (id, baby_id, type, started_at, ended_at, details, created_at, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      row.id,
      row.baby ?? "baby-1",
      row.type,
      row.at,
      row.ended ?? null,
      row.details === undefined ? null : JSON.stringify(row.details),
      row.at,
      row.createdBy ?? "Mum",
    ],
  });
}

/**
 * Two households. house-1 has two babies and every kind of dashboard input:
 * more than 50 recent entries, today's and older milk, a frozen packet near its
 * expiry, future-dated entries, open and closed sleeps, a timer, a weight, a
 * childcare session and a committed caretaker import.
 */
async function seed(client: Client) {
  const stmts: Array<{ sql: string; args: unknown[] }> = [
    { sql: "INSERT INTO households (id, invite_code, created_at) VALUES (?, ?, ?)", args: ["house-1", "AAA111", sgt("2026-07-01")] },
    { sql: "INSERT INTO households (id, invite_code, created_at) VALUES (?, ?, ?)", args: ["house-2", "BBB222", sgt("2026-07-01")] },
    { sql: "INSERT INTO users (id, household_id, name, created_at) VALUES (?, ?, ?, ?)", args: ["user-1", "house-1", "Mum", sgt("2026-07-01")] },
    { sql: "INSERT INTO users (id, household_id, name, created_at) VALUES (?, ?, ?, ?)", args: ["user-2", "house-1", "JY", sgt("2026-07-01")] },
    { sql: "INSERT INTO users (id, household_id, name, created_at) VALUES (?, ?, ?, ?)", args: ["user-3", "house-2", "Dad", sgt("2026-07-01")] },
    { sql: "INSERT INTO babies (id, household_id, name, birth_date, created_at) VALUES (?, ?, ?, ?, ?)", args: ["baby-1", "house-1", "Pip", sgt("2026-07-01"), sgt("2026-07-01")] },
    { sql: "INSERT INTO babies (id, household_id, name, birth_date, created_at) VALUES (?, ?, ?, ?, ?)", args: ["baby-2", "house-1", "Pod", sgt("2026-07-01"), sgt("2026-07-02")] },
    { sql: "INSERT INTO babies (id, household_id, name, birth_date, created_at) VALUES (?, ?, ?, ?, ?)", args: ["baby-3", "house-2", "Other", sgt("2026-08-01"), sgt("2026-08-01")] },
    { sql: "INSERT INTO measurements (id, baby_id, measured_at, weight_g, created_at) VALUES (?, ?, ?, ?, ?)", args: ["m-1", "baby-1", sgt("2026-10-01"), 5200, sgt("2026-10-01")] },
    { sql: "INSERT INTO measurements (id, baby_id, measured_at, weight_g, created_at) VALUES (?, ?, ?, ?, ?)", args: ["m-2", "baby-1", sgt("2026-10-15"), 5600, sgt("2026-10-15")] },
    {
      sql: "INSERT INTO active_timers (id, baby_id, type, started_at, current_side, side_switches, started_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: ["timer-1", "baby-2", "breastfeed", NOW - 20 * MINUTE, "left", "[]", "Mum"],
    },
  ];
  for (const stmt of stmts) await client.execute(stmt as never);

  // Three weeks of interleaved history for both babies (well over 50 rows).
  let n = 0;
  for (let day = 21; day >= 0; day -= 1) {
    const base = NOW - day * 24 * HOUR;
    for (const [offset, baby] of [[-9 * HOUR, "baby-1"], [-7 * HOUR, "baby-2"], [-5 * HOUR, "baby-1"], [-3 * HOUR, "baby-1"]] as const) {
      const at = base + offset - (n % 7) * MINUTE;
      n += 1;
      await insertActivity(client, { id: `bf-${n}`, baby, type: "bottlefeed", at, details: { milkType: n % 3 ? "breastmilk" : "formula", amount: 60 + (n % 5) * 10 }, createdBy: n % 4 ? "Mum" : "user-2" });
      await insertActivity(client, { id: `pump-${n}`, baby, type: "pump", at: at - 30 * MINUTE, details: { amount: 90 } });
      await insertActivity(client, { id: `diaper-${n}`, baby, type: "diaper", at: at + 10 * MINUTE, details: { kind: "wet" } });
    }
    await insertActivity(client, { id: `sleep-${day}`, type: "sleep", at: base - 2 * HOUR, ended: base - HOUR });
  }
  await insertActivity(client, { id: "sleep-open", type: "sleep", at: NOW - 40 * MINUTE, ended: null });
  await insertActivity(client, { id: "adjust-1", type: "bankadjust", at: NOW - 6 * 24 * HOUR, details: { amount: 120 } });
  await insertActivity(client, { id: "adjust-2", type: "bankadjust", at: NOW - 5 * 24 * HOUR, details: { amount: -30 } });
  // Frozen packet whose 3-month expiry falls 45 minutes after NOW.
  await insertActivity(client, { id: "freeze-old", type: "bankfreeze", at: Date.parse("2026-07-20T07:45:00Z"), details: { amount: 100, source: "reconcile" } });
  await insertActivity(client, { id: "freeze-new", type: "bankfreeze", at: NOW - 2 * 24 * HOUR, details: { amount: 80, source: "available" } });
  await insertActivity(client, { id: "thaw-1", type: "bankthaw", at: NOW - 24 * HOUR, details: { packetId: "freeze-new", amount: 80 } });
  // Future-dated entries go live 20 minutes and 3 hours after NOW.
  await insertActivity(client, { id: "pump-future", type: "pump", at: NOW + 20 * MINUTE, details: { amount: 150 } });
  await insertActivity(client, { id: "bf-future", type: "bottlefeed", at: NOW + 3 * HOUR, details: { milkType: "breastmilk", amount: 70 } });
  // house-2 gets a little data of its own.
  await insertActivity(client, { id: "other-1", baby: "baby-3", type: "bottlefeed", at: NOW - HOUR, details: { milkType: "formula", amount: 50 } });

  const childcareColumns = await client.execute("SELECT name FROM pragma_table_info('childcare_sessions')");
  if (childcareColumns.rows.length > 0) {
    await client.execute({
      sql: `INSERT INTO childcare_sessions (id, baby_id, checked_in_at, checked_out_at, check_in_request_id, pending_import, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: ["cc-1", "baby-1", NOW - 26 * HOUR, NOW - 18 * HOUR, "req-1", 1, NOW - 26 * HOUR, NOW - 18 * HOUR],
    });
  }
}

const etag = (response: Response) => response.headers.get("x-dashboard-tag");
const UNCHANGED = 204;

// The old query left entries with the same start time in arbitrary order; the
// new one breaks ties newest-entered first. Compare with ties ordered alike.
type Row = { started_at: number; created_at: number; id: string };
// The legacy route predates sleep blips, night feeds and recent weights; separate tests cover these reads.
function tieOrdered<T extends { activities?: Row[]; sleepBlips?: unknown; nightFeeds?: unknown; recentWeights?: unknown }>(input: T): T {
  const { sleepBlips: _sleepBlips, nightFeeds: _nightFeeds, recentWeights: _recentWeights, ...body } = input;
  if (!Array.isArray(body.activities)) return body as T;
  const activities = [...body.activities].sort((a, b) =>
    b.started_at - a.started_at || b.created_at - a.created_at || a.id.localeCompare(b.id));
  return { ...body, activities } as T;
}

async function dashboardJson(handler: typeof getDashboard, opts?: Parameters<typeof dashboardRequest>[0]) {
  const response = await handler(dashboardRequest(opts));
  assert.equal(response.status, 200);
  return response.json();
}

function setClock(t: TestContext, at: number) {
  t.mock.timers.enable({ apis: ["Date"], now: at });
}

test("migration creates the counter and triggers, is idempotent, and bumps the counter", async (t) => {
  const client = await openDb(t);
  assert.equal(await isDashboardVersionSchemaReady(client), true);
  const triggers = await client.execute("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_dashboard_version_%'");
  assert.equal(triggers.rows.length, DASHBOARD_VERSION_TABLES.length * 3);
  const before = Number((await client.execute("SELECT version FROM dashboard_version")).rows[0].version);
  await migrate();
  const rows = await client.execute("SELECT version FROM dashboard_version");
  assert.equal(rows.rows.length, 1, "exactly one counter row");
  assert.ok(Number(rows.rows[0].version) > before, "re-running migrations invalidates cached dashboards");
});

test("responses are identical to the pre-change route at many points in time", async (t) => {
  const client = await openDb(t);
  await seed(client);
  const instants = [
    NOW,
    NOW + 19 * MINUTE,
    NOW + 21 * MINUTE,
    NOW + 44 * MINUTE,
    NOW + 46 * MINUTE,
    NOW + 3 * HOUR + MINUTE,
    sgt("2026-10-20", "23:59"),
    sgt("2026-10-21", "00:00"),
    sgt("2026-10-21", "00:01"),
    sgt("2026-10-22", "09:00"),
  ];
  for (const at of instants) {
    t.mock.timers.reset();
    setClock(t, at);
    for (const household of ["house-1", "house-2", "missing-house"]) {
      const legacy = await dashboardJson(legacyDashboard, { household });
      const current = await dashboardJson(getDashboard, { household });
      assert.deepEqual(tieOrdered(current), tieOrdered(legacy), `${household} at ${new Date(at).toISOString()}`);
    }
  }
});

test("the recent list is the newest 50 across all of a household's babies", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const body = await dashboardJson(getDashboard);
  assert.equal(body.activities.length, 50);
  assert.deepEqual(new Set(body.activities.map((a: { baby_id: string }) => a.baby_id)), new Set(["baby-1", "baby-2"]));
  const startedAts = body.activities.map((a: { started_at: number }) => a.started_at);
  assert.deepEqual(startedAts, [...startedAts].sort((a, b) => b - a));
  const newestInDb = await client.execute(`SELECT a.id FROM activities a JOIN babies b ON b.id = a.baby_id
    WHERE b.household_id = 'house-1' AND a.type NOT IN ('bankfreeze','bankthaw','bankdiscard')
    ORDER BY a.started_at DESC LIMIT 50`);
  assert.deepEqual(body.activities.map((a: { id: string }) => a.id), newestInDb.rows.map((r) => r.id));
});

test("sleep blips from the last 15 days come back for the household, oldest first", async (t) => {
  const client = await openDb(t);
  await seed(client);
  const day = 24 * 60 * 60 * 1000;
  await client.batch([
    { sql: "INSERT INTO activities (id, baby_id, type, started_at, ended_at, details, created_at) VALUES ('blip-old','baby-1','sleepblip',?,?,'{}',?)", args: [NOW - 16 * day, NOW - 16 * day + 60_000, NOW - 16 * day] },
    { sql: "INSERT INTO activities (id, baby_id, type, started_at, ended_at, details, created_at) VALUES ('blip-2','baby-1','sleepblip',?,NULL,'{}',?)", args: [NOW - 60_000, NOW - 60_000] },
    { sql: "INSERT INTO activities (id, baby_id, type, started_at, ended_at, details, created_at) VALUES ('blip-1','baby-1','sleepblip',?,?,?,?)", args: [NOW - 2 * day, NOW - 2 * day + 120_000, JSON.stringify({ ending: "self" }), NOW - 2 * day] },
  ], "write");
  setClock(t, NOW);
  const body = await dashboardJson(getDashboard);
  assert.deepEqual(body.sleepBlips.map((b: { id: string }) => b.id), ["blip-1", "blip-2"]);
  assert.equal(JSON.parse(body.sleepBlips[0].details).ending, "self");
  assert.equal(body.sleepBlips[1].ended_at, null);
  const other = await dashboardJson(getDashboard, { household: "house-2" });
  assert.deepEqual(other.sleepBlips, []);
});

test("night feeds from the last 15 days include both feed types for the household, oldest first", async (t) => {
  const client = await openDb(t);
  await seed(client);
  await client.execute("DELETE FROM activities WHERE type IN ('bottlefeed', 'breastfeed')");
  const cutoff = NOW - 15 * 24 * HOUR;
  await insertActivity(client, { id: "feed-old", type: "bottlefeed", at: cutoff - 1 });
  await insertActivity(client, { id: "feed-cutoff", type: "breastfeed", at: cutoff });
  await insertActivity(client, { id: "feed-2", baby: "baby-2", type: "breastfeed", at: NOW - MINUTE, details: { duration: 600 } });
  await insertActivity(client, { id: "feed-1", type: "bottlefeed", at: cutoff + 1, details: { amount: 90, milkType: "formula" } });
  await insertActivity(client, { id: "feed-other", baby: "baby-3", type: "bottlefeed", at: NOW - HOUR });
  setClock(t, NOW);
  const body = await dashboardJson(getDashboard);
  assert.deepEqual(body.nightFeeds, [
    { id: "feed-1", baby_id: "baby-1", type: "bottlefeed", started_at: cutoff + 1, details: JSON.stringify({ amount: 90, milkType: "formula" }) },
    { id: "feed-2", baby_id: "baby-2", type: "breastfeed", started_at: NOW - MINUTE, details: JSON.stringify({ duration: 600 }) },
  ]);
  const other = await dashboardJson(getDashboard, { household: "house-2" });
  assert.deepEqual(other.nightFeeds.map((row: { id: string }) => row.id), ["feed-other"]);
});

test("an unchanged poll answers 204 with no body, and a matching tag is required", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const first = await getDashboard(dashboardRequest());
  assert.equal(first.status, 200);
  const tag = etag(first);
  assert.match(tag ?? "", /^"dv1\./);
  assert.equal(first.headers.get("cache-control"), "private, no-store");

  const second = await getDashboard(dashboardRequest({ ifNoneMatch: tag }));
  assert.equal(second.status, UNCHANGED);
  assert.equal(await second.text(), "");
  assert.equal(etag(second), tag);
  assert.equal(first.headers.get("etag"), tag, "the standard ETag carries the same tag");

  const standard = await getDashboard(dashboardRequest({ ifNoneMatch: tag, standard: true }));
  assert.equal(standard.status, 304, "plain If-None-Match still gets a 304");
  assert.equal(standard.headers.get("etag"), tag);

  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: `W/${tag}` }))).status, UNCHANGED, "weak form accepted");
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: `"other", ${tag}` }))).status, UNCHANGED, "tag lists accepted");
  for (const bad of ['"garbage"', "*", tag!.replace("dv1.", "dv2."), tag!.replace(/\.\d+"$/, '.99999999999999"').replace(/\.(\d+)-(\d+)\./, ".$1-0.")]) {
    assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: bad }))).status, 200, `rejects ${bad}`);
  }
  assert.equal((await getDashboard(dashboardRequest({ household: "house-2", ifNoneMatch: tag }))).status, 200,
    "another household never gets an unchanged answer for this tag");
});

test("every insert, update and delete on a dashboard input invalidates the tag", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const writes: Record<string, [string, string, string]> = {
    households: [
      "INSERT INTO households (id, invite_code, created_at) VALUES ('house-x', 'XXX999', 1)",
      "UPDATE households SET created_at = created_at WHERE id = 'house-x'",
      "DELETE FROM households WHERE id = 'house-x'",
    ],
    users: [
      "INSERT INTO users (id, household_id, name, created_at) VALUES ('user-x', 'house-1', 'Gran', 1)",
      "UPDATE users SET name = 'Granny' WHERE id = 'user-x'",
      "DELETE FROM users WHERE id = 'user-x'",
    ],
    babies: [
      "INSERT INTO babies (id, household_id, name, created_at) VALUES ('baby-x', 'house-1', 'New', 1)",
      "UPDATE babies SET name = 'Newer' WHERE id = 'baby-x'",
      "DELETE FROM babies WHERE id = 'baby-x'",
    ],
    activities: [
      `INSERT INTO activities (id, baby_id, type, started_at, created_at) VALUES ('act-x', 'baby-1', 'diaper', ${NOW - 1000}, ${NOW})`,
      "UPDATE activities SET details = '{\"kind\":\"dirty\"}' WHERE id = 'act-x'",
      "DELETE FROM activities WHERE id = 'act-x'",
    ],
    active_timers: [
      `INSERT INTO active_timers (id, baby_id, type, started_at) VALUES ('timer-x', 'baby-1', 'breastfeed', ${NOW})`,
      "UPDATE active_timers SET current_side = 'right' WHERE id = 'timer-x'",
      "DELETE FROM active_timers WHERE id = 'timer-x'",
    ],
    measurements: [
      `INSERT INTO measurements (id, baby_id, measured_at, weight_g, created_at) VALUES ('m-x', 'baby-1', ${NOW}, 5700, ${NOW})`,
      "UPDATE measurements SET weight_g = 5800 WHERE id = 'm-x'",
      "DELETE FROM measurements WHERE id = 'm-x'",
    ],
    childcare_sessions: [
      `INSERT INTO childcare_sessions (id, baby_id, checked_in_at, check_in_request_id, created_at, updated_at) VALUES ('cc-x', 'baby-1', ${NOW}, 'req-x', ${NOW}, ${NOW})`,
      `UPDATE childcare_sessions SET checked_out_at = ${NOW} WHERE id = 'cc-x'`,
      "DELETE FROM childcare_sessions WHERE id = 'cc-x'",
    ],
    paper_log_import_batches: [
      `INSERT INTO paper_log_import_batches (id, household_id, baby_id, status, created_at) VALUES ('batch-x', 'house-1', 'baby-1', 'staged', ${NOW})`,
      "UPDATE paper_log_import_batches SET status = 'committed' WHERE id = 'batch-x'",
      "DELETE FROM paper_log_import_batches WHERE id = 'batch-x'",
    ],
    sick_mode_episodes: [
      `INSERT INTO sick_mode_episodes (id, baby_id, started_at, baseline_daily_ml, baseline_kind, baseline_available_day_count, baseline_source_days, created_at) VALUES ('sick-x', 'baby-1', ${NOW}, 500, 'manual', 0, '[]', ${NOW})`,
      "UPDATE sick_mode_episodes SET baseline_daily_ml = 600 WHERE id = 'sick-x'",
      "DELETE FROM sick_mode_episodes WHERE id = 'sick-x'",
    ],
    sick_mode_medications: [
      `INSERT INTO sick_mode_medications (id, episode_id, name, dose_text, as_needed, created_at, updated_at) VALUES ('med-x', 'sick-parent', 'Medicine', '5 ml', 1, ${NOW}, ${NOW})`,
      "UPDATE sick_mode_medications SET dose_text = '6 ml' WHERE id = 'med-x'",
      "DELETE FROM sick_mode_medications WHERE id = 'med-x'",
    ],
    sick_mode_doses: [
      `INSERT INTO sick_mode_doses (id, medication_id, given_at, dose_text, request_id, created_at, updated_at) VALUES ('dose-x', 'med-parent', ${NOW}, '5 ml', 'dose-request-x', ${NOW}, ${NOW})`,
      "UPDATE sick_mode_doses SET dose_text = '6 ml' WHERE id = 'dose-x'",
      "DELETE FROM sick_mode_doses WHERE id = 'dose-x'",
    ],
  };
  assert.deepEqual(Object.keys(writes).sort(), [...DASHBOARD_VERSION_TABLES].sort(), "every covered table is exercised");

  // The per-table loop deletes each inserted row before reaching its children.
  // Keep closed parents available for the medication and dose INSERT cases.
  await client.execute(`INSERT INTO sick_mode_episodes (id, baby_id, started_at, ended_at, baseline_daily_ml, baseline_kind, baseline_available_day_count, baseline_source_days, created_at) VALUES ('sick-parent', 'baby-1', ${NOW - 1000}, ${NOW - 500}, 500, 'manual', 0, '[]', ${NOW - 1000})`);
  await client.execute(`INSERT INTO sick_mode_medications (id, episode_id, name, dose_text, as_needed, created_at, updated_at) VALUES ('med-parent', 'sick-parent', 'Parent medicine', '5 ml', 1, ${NOW - 1000}, ${NOW - 1000})`);

  let tag = etag(await getDashboard(dashboardRequest()));
  for (const [table, statements] of Object.entries(writes)) {
    for (const sql of statements) {
      await client.execute(sql);
      const response = await getDashboard(dashboardRequest({ ifNoneMatch: tag }));
      assert.equal(response.status, 200, `${table}: ${sql.slice(0, 40)} must invalidate`);
      const next = etag(response);
      assert.notEqual(next, tag);
      tag = next;
      assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: tag }))).status, UNCHANGED, "settles again");
    }
  }

  // Writes the dashboard never reads leave cached answers alone.
  await client.execute(`INSERT INTO notification_log (id, household_id, kind, sent_at) VALUES ('n-x', 'house-1', 'feed', ${NOW})`);
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: tag }))).status, UNCHANGED);
});

test("writes through the real API routes invalidate the tag and show up", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const tag = etag(await getDashboard(dashboardRequest()));

  const created = await postActivity(jsonRequest("/api/activities", {
    babyId: "baby-1", type: "diaper", startedAt: NOW - MINUTE, details: { kind: "dirty" },
  }));
  assert.equal(created.status, 200, await created.clone().text());
  const afterPost = await getDashboard(dashboardRequest({ ifNoneMatch: tag }));
  assert.equal(afterPost.status, 200);
  const body = await afterPost.json();
  assert.ok(body.activities.some((a: { type: string; started_at: number }) => a.type === "diaper" && a.started_at === NOW - MINUTE),
    "the new entry is in the recent list");

  const timer = await startTimer(jsonRequest("/api/active-timers", { babyId: "baby-1", type: "breastfeed" }));
  assert.ok(timer.status < 300, await timer.clone().text());
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: etag(afterPost) }))).status, 200);
});

test("tags expire at SGT midnight, when future entries go live, when packets expire, and after an hour", async (t) => {
  const client = await openDb(t);
  await seed(client);
  const tagAt = async (at: number) => {
    t.mock.timers.reset();
    setClock(t, at);
    return etag(await getDashboard(dashboardRequest()));
  };
  const statusAt = async (at: number, tag: string | null) => {
    t.mock.timers.reset();
    setClock(t, at);
    return (await getDashboard(dashboardRequest({ ifNoneMatch: tag }))).status;
  };

  // pump-future goes live at NOW + 20 min.
  const tag = await tagAt(NOW);
  assert.equal(await statusAt(NOW + 19 * MINUTE, tag), UNCHANGED);
  assert.equal(await statusAt(NOW + 20 * MINUTE, tag), 200);

  // freeze-old expires at 15:45 SGT, 45 min after NOW.
  const afterPump = await tagAt(NOW + 21 * MINUTE);
  assert.equal(await statusAt(NOW + 44 * MINUTE, afterPump), UNCHANGED);
  t.mock.timers.reset();
  setClock(t, NOW + 45 * MINUTE);
  const expired = await dashboardJson(getDashboard);
  assert.equal(expired.pumpedMilk.frozenPackets.find((p: { id: string }) => p.id === "freeze-old").isExpired, true);
  assert.equal(await statusAt(NOW + 45 * MINUTE, afterPump), 200);

  // bf-future goes live at 18:00; between, the one-hour cap still forces a refetch.
  const afterExpiry = await tagAt(NOW + 46 * MINUTE);
  assert.equal(await statusAt(NOW + 105 * MINUTE, afterExpiry), UNCHANGED);
  assert.equal(await statusAt(NOW + 106 * MINUTE, afterExpiry), 200, "one-hour cap");

  // Nothing pending late at night: midnight still rolls the day over.
  await client.execute({ sql: "DELETE FROM activities WHERE started_at > ?", args: [NOW] });
  const lateTag = await tagAt(sgt("2026-10-20", "23:30"));
  assert.equal(await statusAt(sgt("2026-10-20", "23:59"), lateTag), UNCHANGED);
  assert.equal(await statusAt(sgt("2026-10-21", "00:00"), lateTag), 200);
});

test("whenever an unchanged answer is given, the full answer really would have been the same", async (t) => {
  // Property check for time-dependence nobody listed: across many random
  // moments with no writes, any time the new route reuses an earlier answer,
  // the pre-change route must produce identical JSON at both moments.
  const client = await openDb(t);
  await seed(client);
  let seedValue = 20261020;
  const random = () => (seedValue = (seedValue * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const start = sgt("2026-10-20", "12:00");
  const moments = Array.from({ length: 120 }, () => start + Math.floor(random() * 40 * HOUR)).sort((a, b) => a - b);
  let reused = 0;
  for (let i = 0; i < moments.length - 1; i += 1) {
    const [early, late] = [moments[i], moments[i + 1 + Math.floor(random() * Math.min(3, moments.length - i - 1))]];
    t.mock.timers.reset();
    setClock(t, early);
    const earlyResponse = await getDashboard(dashboardRequest());
    const earlyLegacy = await dashboardJson(legacyDashboard);
    t.mock.timers.reset();
    setClock(t, late);
    const lateResponse = await getDashboard(dashboardRequest({ ifNoneMatch: etag(earlyResponse) }));
    if (lateResponse.status !== UNCHANGED) continue;
    reused += 1;
    assert.deepEqual(await dashboardJson(legacyDashboard), earlyLegacy,
      `unchanged at ${new Date(late).toISOString()} for answer from ${new Date(early).toISOString()}`);
  }
  assert.ok(reused >= 30, `expected many reuses to check, got ${reused}`);
});

test("before the migration the route still works, matches the old answer, and sends no tag", async (t) => {
  const client = await openDb(t);
  await client.execute("DROP TABLE dashboard_version");
  for (const row of (await client.execute("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_dashboard_version_%'")).rows) {
    await client.execute(`DROP TRIGGER ${row.name}`);
  }
  await seed(client);
  setClock(t, NOW);
  const response = await getDashboard(dashboardRequest({ ifNoneMatch: '"dv1.local.0000000000000000.1-1.2026-10-20.9999999999999"' }));
  assert.equal(response.status, 200);
  assert.equal(etag(response), null);
  assert.deepEqual(tieOrdered(await response.json()), tieOrdered(await dashboardJson(legacyDashboard)));
});

test("optional: identical answers on a local copy of real data (MCPHEE_DASHBOARD_FIXTURE_DB)", async (t) => {
  const fixture = process.env.MCPHEE_DASHBOARD_FIXTURE_DB;
  if (!fixture) return t.skip("set MCPHEE_DASHBOARD_FIXTURE_DB to a local copy of the preview database");
  const saved = process.env.TURSO_DATABASE_URL;
  process.env.TURSO_DATABASE_URL = `file:${fixture}`;
  t.after(() => {
    if (saved === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = saved;
  });
  const client = createClient({ url: `file:${fixture}` });
  const households = (await client.execute("SELECT id FROM households")).rows.map((r) => String(r.id));
  client.close();
  const realNow = Date.now();
  for (const at of [realNow, realNow - 2 * HOUR, realNow - 7 * 24 * HOUR, sgt("2026-10-16", "00:00"), sgt("2026-10-15", "23:59")]) {
    t.mock.timers.reset();
    setClock(t, at);
    for (const household of households) {
      assert.deepEqual(tieOrdered(await dashboardJson(getDashboard, { household })), tieOrdered(await dashboardJson(legacyDashboard, { household })),
        `household ${household.slice(0, 4)}… at ${new Date(at).toISOString()}`);
      const first = await getDashboard(dashboardRequest({ household }));
      assert.deepEqual(tieOrdered(await first.clone().json()), tieOrdered(await dashboardJson(legacyDashboard, { household })), "cached milk bank too");
      assert.equal((await getDashboard(dashboardRequest({ household, ifNoneMatch: etag(first) }))).status, UNCHANGED);
    }
  }
});

test("if a migration drops a trigger (e.g. a table rebuild), clients fall back to full answers", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const tag = etag(await getDashboard(dashboardRequest()));

  // The usual SQLite rebuild: new table, copy, drop old, rename. Its triggers vanish.
  await client.execute("CREATE TABLE measurements_new AS SELECT * FROM measurements");
  await client.execute("DROP TABLE measurements");
  await client.execute("ALTER TABLE measurements_new RENAME TO measurements");
  assert.equal(await isDashboardVersionSchemaReady(client), false);

  const afterRebuild = await getDashboard(dashboardRequest({ ifNoneMatch: tag }));
  assert.equal(afterRebuild.status, 200, "a tag from before the rebuild no longer matches");
  assert.equal(etag(afterRebuild), null, "no tag is handed out while a trigger is missing");
  assert.equal(afterRebuild.headers.get("etag"), null);

  // Writes to the rebuilt table still reach clients, because every poll is a full answer.
  await client.execute(`INSERT INTO measurements (id, baby_id, measured_at, weight_g, created_at) VALUES ('m-new', 'baby-1', ${NOW}, 6100, ${NOW})`);
  const body = await dashboardJson(getDashboard);
  assert.equal(body.measurement.weight_g, 6100);

  // Re-running migrations restores the triggers and tagging.
  await migrate();
  assert.equal(await isDashboardVersionSchemaReady(client), true);
  const restored = await getDashboard(dashboardRequest());
  assert.ok(etag(restored));
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: etag(restored) }))).status, UNCHANGED);
});

test("guard: the dashboard only reads tables whose writes bump the version", async (t) => {
  // If this fails, the dashboard started reading a new table. Add it to
  // DASHBOARD_VERSION_TABLES (src/db/dashboard-version-schema.ts) and run the
  // migration on preview and prod, or phones will show stale data.
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const { createDB } = await import("@/db");
  const db = createDB() as unknown as { execute: (...args: unknown[]) => unknown; batch: (...args: unknown[]) => unknown };
  const seen: string[] = [];
  const sqlOf = (stmt: unknown) => (typeof stmt === "string" ? stmt : String((stmt as { sql: string }).sql));
  const execute = db.execute.bind(db);
  const batch = db.batch.bind(db);
  db.execute = (stmt: unknown, ...rest: unknown[]) => { seen.push(sqlOf(stmt)); return execute(stmt, ...rest); };
  db.batch = (stmts: unknown, ...rest: unknown[]) => { seen.push(...(stmts as unknown[]).map(sqlOf)); return batch(stmts, ...rest); };
  t.after(() => { db.execute = execute; db.batch = batch; });

  for (const household of ["house-1", "house-2"]) await dashboardJson(getDashboard, { household });
  const tables = new Set(seen.flatMap((sql) => [...sql.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_][A-Za-z0-9_]*)/gi)].map((m) => m[1].toLowerCase())));
  const allowed = new Set<string>([
    ...DASHBOARD_VERSION_TABLES,
    "dashboard_version",
    // Derived from activities and babies, which already bump the version; see
    // src/db/milk-ledger-cache-schema.ts for why these must not have triggers.
    "milk_ledger_version",
    "milk_ledger_cache",
    "sqlite_master",
    "pragma_schema_version",
    "pragma_table_info",
  ]);
  assert.ok(tables.size >= 6, `expected to see the dashboard's queries, saw ${[...tables].join(", ")}`);
  assert.deepEqual([...tables].filter((name) => !allowed.has(name)), [], "tables read without a version trigger");
});


test("finding 8: tagged dashboard refreshes when the earliest blip leaves its rolling window", async (t) => {
  const client = await openDb(t);
  await seed(client);
  const expiresAt = NOW + 10 * MINUTE;
  const at = expiresAt - 15 * 24 * HOUR;
  await insertActivity(client, { id: "expiring-blip", type: "sleepblip", at, ended: at + MINUTE });
  await insertActivity(client, { id: "later-blip", type: "sleepblip", at: at + MINUTE, ended: at + 2 * MINUTE });
  setClock(t, NOW);
  const first = await getDashboard(dashboardRequest());
  const tag = etag(first);
  assert.deepEqual((await first.json()).sleepBlips.map((row: { id: string }) => row.id), ["expiring-blip", "later-blip"]);
  t.mock.timers.reset();
  setClock(t, expiresAt - 1);
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: tag }))).status, UNCHANGED);
  t.mock.timers.reset();
  setClock(t, expiresAt);
  const expired = await getDashboard(dashboardRequest({ ifNoneMatch: tag }));
  assert.equal(expired.status, 200);
  assert.deepEqual((await expired.json()).sleepBlips.map((row: { id: string }) => row.id), ["later-blip"]);
  t.mock.timers.reset();
  setClock(t, expiresAt + 1);
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: etag(expired) }))).status, UNCHANGED);
  assert.deepEqual((await dashboardJson(getDashboard)).sleepBlips.map((row: { id: string }) => row.id), ["later-blip"]);
});

test("tagged dashboard refreshes when each night feed leaves its rolling window", async (t) => {
  const client = await openDb(t);
  await seed(client);
  await client.execute("DELETE FROM activities WHERE type IN ('bottlefeed', 'breastfeed')");
  const expiresAt = NOW + 10 * MINUTE;
  const at = expiresAt - 15 * 24 * HOUR;
  await insertActivity(client, { id: "expiring-feed", type: "bottlefeed", at });
  await insertActivity(client, { id: "later-feed", type: "breastfeed", at: at + MINUTE });
  setClock(t, NOW);
  const first = await getDashboard(dashboardRequest());
  const tag = etag(first);
  assert.deepEqual((await first.json()).nightFeeds.map((row: { id: string }) => row.id), ["expiring-feed", "later-feed"]);
  t.mock.timers.reset();
  setClock(t, expiresAt - 1);
  assert.equal((await getDashboard(dashboardRequest({ ifNoneMatch: tag }))).status, UNCHANGED);
  t.mock.timers.reset();
  setClock(t, expiresAt);
  const expired = await getDashboard(dashboardRequest({ ifNoneMatch: tag }));
  assert.equal(expired.status, 200);
  assert.deepEqual((await expired.json()).nightFeeds.map((row: { id: string }) => row.id), ["later-feed"]);
  t.mock.timers.reset();
  setClock(t, expiresAt + MINUTE);
  const expiredAgain = await getDashboard(dashboardRequest({ ifNoneMatch: etag(expired) }));
  assert.equal(expiredAgain.status, 200);
  assert.deepEqual((await expiredAgain.json()).nightFeeds, []);
});


test("recent weights are household scoped, weight-only, newest first and capped at six", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  for (let i = 0; i < 8; i++) {
    await client.execute({
      sql: "INSERT INTO measurements (id, baby_id, measured_at, weight_g, created_at) VALUES (?, ?, ?, ?, ?)",
      args: [`plan-weight-${i}`, i === 7 ? "baby-3" : "baby-1", NOW + i, 6000 + i, NOW],
    });
  }
  await client.execute({
    sql: "INSERT INTO measurements (id, baby_id, measured_at, length_mm, created_at) VALUES ('length-only', 'baby-1', ?, 650, ?)", args: [NOW + 10, NOW],
  });
  const body = await dashboardJson(getDashboard);
  assert.deepEqual(body.recentWeights, [6, 5, 4, 3, 2, 1].map((i) => ({ baby_id: "baby-1", measured_at: NOW + i, weight_g: 6000 + i })));
});


// ---- Milk bank cache (src/lib/milk-ledger-cache.ts) ----

const isLedgerRead = (sql: string) => /a\.type IN \(/.test(sql) && /ORDER BY a\.started_at ASC, a\.created_at ASC/.test(sql);

/** Counts whole-ledger reads made by the current route (the legacy route is not counted). */
async function countingDb(t: TestContext) {
  const { createDB } = await import("@/db");
  const db = createDB() as unknown as { batch: (...args: unknown[]) => unknown };
  const batch = db.batch.bind(db);
  let counting = false;
  let ledgerReads = 0;
  db.batch = (stmts: unknown, ...rest: unknown[]) => {
    if (counting) {
      for (const stmt of stmts as unknown[]) {
        if (isLedgerRead(typeof stmt === "string" ? stmt : String((stmt as { sql: string }).sql))) ledgerReads += 1;
      }
    }
    return batch(stmts, ...rest);
  };
  t.after(() => { db.batch = batch; });
  return async (household = "house-1") => {
    const before = ledgerReads;
    counting = true;
    const current = await dashboardJson(getDashboard, { household });
    counting = false;
    const legacy = await dashboardJson(legacyDashboard, { household });
    assert.deepEqual(tieOrdered(current), tieOrdered(legacy), `${household} matches the full replay`);
    return ledgerReads - before;
  };
}

test("milk bank: replayed once per ledger change, served from the cache otherwise", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const load = await countingDb(t);

  assert.equal(await load(), 1, "first load replays");
  assert.equal(await load(), 0, "second load is cached");
  assert.equal(await load("house-2"), 1, "each household has its own row");

  await insertActivity(client, { id: "diaper-x", type: "diaper", at: NOW - MINUTE, details: { kind: "wet" } });
  assert.equal(await load(), 0, "a diaper does not touch the ledger");
  await client.execute("UPDATE activities SET details = '{\"kind\":\"dirty\"}' WHERE id = 'diaper-x'");
  assert.equal(await load(), 0, "nor does editing one");

  const ledgerWrites = [
    ["pump insert", () => insertActivity(client, { id: "pump-x", type: "pump", at: NOW - MINUTE, details: { amount: 45 } })],
    ["bottle edit", () => client.execute("UPDATE activities SET details = '{\"milkType\":\"breastmilk\",\"amount\":200}' WHERE id = 'bf-80'")],
    ["bottle time edit", () => client.execute(`UPDATE activities SET started_at = ${NOW - 2 * MINUTE} WHERE id = 'bf-79'`)],
    ["pump delete", () => client.execute("DELETE FROM activities WHERE id = 'pump-x'")],
    ["diaper turned into a bottle", () => client.execute("UPDATE activities SET type = 'bottlefeed', details = '{\"milkType\":\"breastmilk\",\"amount\":30}' WHERE id = 'diaper-x'")],
    ["bottle turned into a note", () => client.execute("UPDATE activities SET type = 'note', details = NULL WHERE id = 'diaper-x'")],
    ["bank adjust", () => insertActivity(client, { id: "adjust-x", type: "bankadjust", at: NOW - MINUTE, details: { amount: 25 } })],
    ["freeze", () => insertActivity(client, { id: "freeze-x", type: "bankfreeze", at: NOW - MINUTE, details: { amount: 20, source: "reconcile" } })],
    ["discard", () => insertActivity(client, { id: "discard-x", type: "bankdiscard", at: NOW - MINUTE / 2, details: { packetId: "freeze-x", amount: 20 } })],
  ] as const;
  for (const [label, write] of ledgerWrites) {
    await write();
    assert.equal(await load(), 1, `${label} forces a replay`);
    assert.equal(await load(), 0, `then ${label} is cached`);
  }

  // A baby moving household changes both households' ledgers.
  assert.equal(await load("house-2"), 1);
  await client.execute("UPDATE babies SET household_id = 'house-2' WHERE id = 'baby-2'");
  assert.equal(await load(), 1);
  assert.equal(await load("house-2"), 1);
});

test("milk bank: the cache expires when a future entry goes live or a packet expires, and never serves the past", async (t) => {
  const client = await openDb(t);
  await seed(client);
  const at = async (ms: number) => { t.mock.timers.reset(); setClock(t, ms); };
  const load = await countingDb(t);

  await at(NOW);
  assert.equal(await load(), 1);
  await at(NOW + 19 * MINUTE);
  assert.equal(await load(), 0);
  await at(NOW + 20 * MINUTE);
  assert.equal(await load(), 1, "pump-future went live");
  await at(NOW + 44 * MINUTE);
  assert.equal(await load(), 0);
  await at(NOW + 45 * MINUTE);
  assert.equal(await load(), 1, "freeze-old expired");
  await at(NOW + 10 * MINUTE);
  assert.equal(await load(), 1, "an answer computed later is not reused for an earlier moment");
  await client.execute({ sql: "DELETE FROM activities WHERE started_at > ?", args: [NOW + HOUR] });
  await at(NOW + HOUR);
  assert.equal(await load(), 1);
  await at(NOW + 25 * HOUR - MINUTE);
  assert.equal(await load(), 0, "nothing pending: reused for a day");
  await at(NOW + 25 * HOUR);
  assert.equal(await load(), 1, "recomputed at least daily");
});

test("milk bank: a cache row from another version, schema or format is ignored", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const load = await countingDb(t);
  assert.equal(await load(), 1);

  const fake = JSON.stringify({ pumpedMilk: { availableMl: -1 }, nextChangeAt: null });
  // Proves the row is what gets served when everything matches...
  await client.execute({ sql: "UPDATE milk_ledger_cache SET payload = ? WHERE household_id = 'house-1'", args: [fake] });
  const served = await dashboardJson(getDashboard);
  assert.equal(served.pumpedMilk.availableMl, -1);
  // ...and never when any part of its label is off.
  for (const tweak of [
    "ledger_version = ledger_version - 1",
    "schema_version = schema_version - 1",
    "format = 'old'",
  ]) {
    await client.execute(`UPDATE milk_ledger_cache SET ${tweak}, payload = '${fake}' WHERE household_id = 'house-1'`);
    assert.equal(await load(), 1, tweak);
  }
});

test("milk bank: an older version never overwrites a newer cache row", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const load = await countingDb(t);
  assert.equal(await load(), 1);
  const before = (await client.execute("SELECT ledger_version, payload FROM milk_ledger_cache WHERE household_id = 'house-1'")).rows[0];
  // Same upsert the loader runs, labelled with an older version.
  await client.execute({
    sql: `INSERT INTO milk_ledger_cache (household_id, ledger_version, schema_version, format, computed_at, valid_until, payload)
          VALUES ('house-1', ?, 0, 'mb1', 0, 0, 'stale')
          ON CONFLICT(household_id) DO UPDATE SET ledger_version = excluded.ledger_version, payload = excluded.payload
          WHERE excluded.ledger_version >= milk_ledger_cache.ledger_version`,
    args: [Number(before.ledger_version) - 1],
  });
  const after = (await client.execute("SELECT ledger_version, payload FROM milk_ledger_cache WHERE household_id = 'house-1'")).rows[0];
  assert.deepEqual(after, before);
  const source = await import("node:fs").then((fs) => fs.readFileSync(new URL("../../../lib/milk-ledger-cache.ts", import.meta.url), "utf8"));
  assert.match(source, /WHERE excluded\.ledger_version >= milk_ledger_cache\.ledger_version/, "the loader keeps this guard");
});

test("milk bank: a dropped trigger stops cache use and cache writes", async (t) => {
  const client = await openDb(t);
  await seed(client);
  setClock(t, NOW);
  const load = await countingDb(t);
  assert.equal(await load(), 1);
  const computedAt = async () => (await client.execute("SELECT computed_at FROM milk_ledger_cache")).rows.map((row) => Number(row.computed_at));
  const before = await computedAt();

  await client.execute("DROP TRIGGER trg_milk_ledger_activities_insert");
  await insertActivity(client, { id: "pump-x", type: "pump", at: NOW - MINUTE, details: { amount: 45 } });
  t.mock.timers.reset();
  setClock(t, NOW + MINUTE);
  assert.equal(await load(), 1, "schema change: the old row is not trusted, and the new pump shows");
  assert.equal(await load(), 1, "nothing is cached while a trigger is missing");
  assert.deepEqual(await computedAt(), before);

  await migrate();
  assert.equal(await load(), 1);
  assert.equal(await load(), 0, "migration restores caching");
});

test("milk bank: before its migration the dashboard replays every time and matches the old answer", async (t) => {
  const client = await openDb(t);
  for (const row of (await client.execute("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_milk_ledger_%'")).rows) {
    await client.execute(`DROP TRIGGER ${row.name}`);
  }
  await client.execute("DROP TABLE milk_ledger_cache");
  await client.execute("DROP TABLE milk_ledger_version");
  await seed(client);
  setClock(t, NOW);
  const load = await countingDb(t);
  assert.equal(await load(), 1);
  assert.equal(await load(), 1);
  assert.ok(etag(await getDashboard(dashboardRequest())), "dashboard tags are unaffected");
});
