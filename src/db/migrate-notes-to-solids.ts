/**
 * One-off migration: food notes ("Solids: …", "BLW …") become `solids`
 * activities with meal, foods, servings and remarks read from the text.
 *
 * Backs up the affected rows to ~/mcphee-backups first; the backup holds the
 * original note rows, so the change can be reversed. Idempotent: converted
 * rows are no longer notes, so a re-run finds nothing. Notes that are not
 * about food (medicines, "Vomitted while eating…") are left alone.
 *
 * Reads TURSO_DATABASE_URL / TURSO_AUTH_TOKEN from the environment and never
 * prints them. Pass --dry-run to print the plan without writing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";

import { parseActivityDetails } from "../lib/milk-volumes";
import { foodName, parseSolidsNote } from "../lib/solids";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is required");
  console.log(`Target database host: ${new URL(url.replace(/^libsql:/, "https:")).host || url}`);
  const db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  try {
    const rows = (await db.execute("SELECT * FROM activities WHERE type = 'note' ORDER BY started_at")).rows;
    const planned = rows.flatMap((row) => {
      const notes = parseActivityDetails(row.details).notes;
      if (typeof notes !== "string") return [];
      const details = parseSolidsNote(notes, Number(row.started_at));
      return details ? [{ id: String(row.id), notes, details, row }] : [];
    });
    for (const item of planned) {
      console.log(`${item.id}: ${item.notes}\n    → ${item.details.meal} · ${item.details.foods.map(foodName).join(", ") || "(no food named)"}`);
    }
    if (dryRun || planned.length === 0) {
      console.log(dryRun ? `Dry run: ${planned.length} notes would become solids.` : "No food notes left.");
      return;
    }

    const dir = join(homedir(), "mcphee-backups");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `notes-to-solids-pre-migration-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify({ takenAt: new Date().toISOString(), activities: planned.map((item) => item.row) },
      (_key, value) => (typeof value === "bigint" ? Number(value) : value), 2), { mode: 0o600 });
    console.log(`Backup: ${file} (${planned.length} notes)`);

    await db.batch(planned.map((item) => ({
      sql: "UPDATE activities SET type = 'solids', details = ? WHERE id = ? AND type = 'note'",
      args: [JSON.stringify(item.details), item.id],
    })), "write");
    const count = await db.execute("SELECT COUNT(*) AS n FROM activities WHERE type = 'solids'");
    console.log(`Converted ${planned.length} notes to solids. Solids rows now: ${count.rows[0].n}`);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error("Notes-to-solids migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
