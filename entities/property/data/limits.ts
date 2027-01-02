import { ReadFailure, mustRows } from "@/kernel/data/read";
import type { Limits } from "../lib/scorecard";
import { propertyDb } from "./db";

type LimitsRow = { today: string; tz: string; aged_days: number; arrears_days: number; quote_wait_days: number; renewal_days: number };

/**
 * What the agency decided, with a default for anything it has not, and today's date where it works.
 * Read from the view the lists themselves count by, so a page's day and labels are never another's.
 */
export async function readLimits(): Promise<Limits> {
  const [row] = mustRows(
    await propertyDb.from("property_limits").select("today, tz, aged_days, arrears_days, quote_wait_days, renewal_days").limit(1),
    "[property] the agency's limits",
  ) as LimitsRow[];
  if (!row) throw new ReadFailure("[property] the agency's limits", "no row");
  return { today: row.today, zone: row.tz, longDays: row.aged_days, arrearsDays: row.arrears_days, quoteDays: row.quote_wait_days, renewalDays: row.renewal_days };
}
