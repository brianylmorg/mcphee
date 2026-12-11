import { NextRequest, NextResponse } from "next/server";
import { createDB } from "@/db";
import { requireBabyInHousehold } from "@/lib/db/household";
import { parseActivityDetails } from "@/lib/milk-volumes";
import { readSolidsDetails, SOLIDS_TYPE, type SolidsEntry } from "@/lib/solids";

export const runtime = "nodejs";

/** Most solids a baby will log in years; keeps the read bounded. */
const MAX_ENTRIES = 2000;

/**
 * GET ?babyId= → every solids meal for the baby, oldest first.
 * Read on demand (the Solids view and the log form), never polled, so the
 * dashboard's read budget and triggers are unchanged.
 */
export async function GET(request: NextRequest) {
  const householdId = request.cookies.get("mcphee_hh")?.value;
  if (!householdId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const babyId = new URL(request.url).searchParams.get("babyId");
  try {
    const db = createDB();
    const babyError = await requireBabyInHousehold(db, babyId, householdId);
    if (babyError) return babyError;
    const result = await db.execute({
      sql: `SELECT id, started_at, details FROM activities
            WHERE baby_id = ? AND type = ?
            ORDER BY started_at DESC LIMIT ?`,
      args: [babyId!, SOLIDS_TYPE, MAX_ENTRIES],
    });
    const entries: SolidsEntry[] = result.rows.map((row) => ({
      id: String(row.id),
      startedAt: Number(row.started_at),
      details: readSolidsDetails(parseActivityDetails(row.details)),
    })).reverse();
    return NextResponse.json({ entries }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    console.error("Solids API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
