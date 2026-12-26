import { mustRows } from "@/kernel/data/read";
import type { PropertyItem } from "../lib/items";
import type { MustDo } from "../lib/must";
import { MUST_TICK, itemTick, type TickCheck } from "../lib/tick";
import { propertyDb } from "./db";
import { readMustDoAt } from "./must";
import { syncNow } from "./run";

// Asking the property system at once about one thing someone says is done, so a tick made there is
// seen within seconds and not at the next sync. It runs the sync's own read of that resource, which
// returns what changed since the last run, and then looks at the lists again.
//
// Nothing is hidden and nothing of our own is written: the system's tick is the record, and what is
// still open there stays on the list. An inspection cannot be asked about by itself, so what clears on
// one waits for the next sync, and says so.

/** `waits-for-sync`: the system did not answer in time, or could not be asked. `clears-at-sync`: only a sync can tell. */
export type Recheck = "confirmed" | "still-open" | "waits-for-sync" | "clears-at-sync";

/** How long a person waits for the system before being told that the next sync will clear it. */
export const RECHECK_MS = 8_000;

type Deps = {
  /** The sync's read of one resource, at once: true when it read and stored everything that changed. */
  read: (resource: "tasks" | "jobs", budgetMs: number) => Promise<boolean>;
  ms: number;
};

async function readNow(resource: "tasks" | "jobs", budgetMs: number): Promise<boolean> {
  const out = await syncNow([resource], budgetMs);
  return "sync" in out && out.sync.failures.length === 0 && out.sync.resourcesDone === 1;
}

/**
 * `work`'s answer, or `fallback` once `ms` has passed. The work may go on or be frozen with the
 * function; either is safe, since the scheduled run reads the same records again.
 */
function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** What the system says now, in time. Never throws. */
function ask(check: TickCheck, stillOpen: () => Promise<boolean>, deps: Partial<Deps>): Promise<Recheck> {
  if (check?.at !== "now") return Promise.resolve("clears-at-sync");
  const { read, ms } = { read: readNow, ms: RECHECK_MS, ...deps };
  const work = async (): Promise<Recheck> => {
    if (!(await read(check.read, ms))) return "waits-for-sync";
    return (await stillOpen()) ? "still-open" : "confirmed";
  };
  const answer = work().catch((e: unknown): Recheck => {
    console.error("[property] recheck", e instanceof Error ? e.message : e);
    return "waits-for-sync";
  });
  return within(answer, ms, "waits-for-sync");
}

type MustKey = Pick<MustDo, "id" | "rule" | "stage">;

/** A must do on the list: still open while it is due at the same stage. */
export const recheckMustDo = (m: MustKey, deps: Partial<Deps> = {}): Promise<Recheck> =>
  ask(MUST_TICK[m.rule], async () => (await readMustDoAt(m.id, m.stage))?.state === "due", deps);

/** A must do's card: it stands for its must do in every state, so one coming up, waiting or paused is still open too. */
export const recheckMustCard = (m: MustKey, deps: Partial<Deps> = {}): Promise<Recheck> =>
  ask(MUST_TICK[m.rule], async () => (await readMustDoAt(m.id, m.stage)) !== null, deps);

/** An item on a list: still open while the lists have it. */
export const recheckItem = (item: Pick<PropertyItem, "id" | "kind">, deps: Partial<Deps> = {}): Promise<Recheck> =>
  ask(
    itemTick(item.kind),
    async () => mustRows(await propertyDb.from("property_items").select("item_id").eq("item_id", item.id).limit(1), "[property] whether an item is still open").length > 0,
    deps,
  );
