import { readFileSync } from "node:fs";
import { parseKeepingTimestamps } from "../client";

// Invented records in the shape PropertyMe's published API documents, parsed the way the client
// parses an answer. Their Timestamps are above 2^53 on purpose: a plain JSON.parse would round them.
type Records = Record<"members" | "contacts" | "lots" | "lots_archived" | "tenancies" | "balances" | "inspections" | "jobtasks" | "tasks", Record<string, unknown>[]>;

export const records = parseKeepingTimestamps(readFileSync(new URL("./records.json", import.meta.url), "utf8")) as Records;
