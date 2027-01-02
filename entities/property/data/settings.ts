import { isTimeZone } from "@/kernel/config/dates";
import { mustRows } from "@/kernel/data/read";
import { propertyDb } from "./db";

/** What the sync needs the agency to have said. `zone` is null until a real time zone is set. */
export type SyncSettings = { zone: string | null; historyFrom: string | null };

export async function syncSettings(): Promise<SyncSettings> {
  const rows = mustRows(
    await propertyDb.from("property_settings").select("key, value").in("key", ["timezone", "history_from"]),
    "[property] the sync's settings",
  ) as { key: string; value: unknown }[];
  const text = (key: string) => {
    const value = rows.find((r) => r.key === key)?.value;
    return typeof value === "string" ? value : null;
  };
  const zone = text("timezone");
  return { zone: isTimeZone(zone) ? zone : null, historyFrom: text("history_from") };
}
