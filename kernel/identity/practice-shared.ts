// The practice company's shared facts (spec: docs/engineering/practice-company.md, "How a
// request finds its world").
//
// A leaf: the database client, the senders and the outside-system clients read the world from here without importing the
// resolver (./practice.ts), which imports the identity layer that imports them.
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { PRACTICE_COOKIE, PRACTICE_REFUSAL_DIGEST, type PracticeRefusalKind } from "./practice-cookie";
import tables from "./practice-tables.json";

// The cookie, its lapse time and the refusal notices live in ./practice-cookie,
// which imports nothing, so the proxy and the client screens can read them.
export {
  nextOfficeMidnight,
  PRACTICE_COOKIE,
  practiceCookieValue,
  practiceLapsesAt,
  readPracticeCookie,
  type PracticeRefusalKind,
} from "./practice-cookie";

/**
 * Which world a request belongs to. `refused` is a request that carries the
 * practice cookie but cannot be in the practice world (it lapsed, the person
 * no longer holds practice.enter, a view as someone else is open, or the resolver
 * could not decide). It is never treated as real: the database client refuses
 * it and every sender holds back.
 */
export type World = "real" | "practice" | "refused";

/** The header the database reads the world from (company_os.world_is_practice()). */
export const WORLD_HEADER = "x-world";

/** The tables that hold a world's rows: every entity's PRACTICE_TABLES (its tables.ts), written here by scripts/gen-deployment.mjs. */
export const FLAGGED_TABLES: ReadonlySet<string> = new Set(tables);

/**
 * The database functions a practice request may call. A function call names no
 * table, so the rule about unflagged tables can't see what it writes; only
 * these, each checked to read without writing and without touching a flagged
 * table, are let through. Everything else is refused in the practice world.
 */
export const PRACTICE_FUNCTIONS: ReadonlySet<string> = new Set([
  "world_is_practice",
  // Reset: the one on the list that writes. It refuses outside the practice world, deletes only
  // practice rows and inserts only practice ones.
  "practice_reset",
  // The search palette's six, reading people, companies, deals, cards, candidates and invoices.
  // Each is declared STABLE, which Postgres holds to reading.
  "search_people",
  "search_companies",
  "search_deals",
  "search_cards",
  "search_candidates",
  "search_invoices",
]);

// ── The resolver ─────────────────────────────────────────────────────────────

// Registered by ./practice.ts, read by the database client and the senders.
// Keyed on globalThis because Next gives routes and actions their own copy of
// each module (W.170).
const WORLD_SOURCE = Symbol.for("company-os.practice.world-source");
type WorldSource = () => Promise<World>;
const registry = globalThis as unknown as Record<symbol, WorldSource | undefined>;

/** Registers what decides a request's world. Called once, by kernel/identity/practice.ts. */
export function registerWorldResolver(source: WorldSource | undefined): void {
  registry[WORLD_SOURCE] = source;
}

/**
 * The current request's world. Outside a live request (a cron, a sync, a
 * script) it is real. With no resolver registered, a request that
 * carries the practice cookie is refused rather than treated as real.
 */
export async function worldForRequest(): Promise<World> {
  const source = registry[WORLD_SOURCE];
  if (source) return source();
  const store = workUnitAsyncStorage.getStore();
  if (store?.type !== "request") return "real";
  return store.cookies.get(PRACTICE_COOKIE) ? "refused" : "real";
}

// ── Refusals ─────────────────────────────────────────────────────────────────

const REASONS: Record<PracticeRefusalKind, string> = {
  "shared-table": "This table is shared with the real company, so it can be read but not changed here",
  schema: "Only the company's own data can be reached from here",
  function: "This database function isn't on the practice world's read-only list",
  file: "Uploading or removing a file would change the real company",
  login: "Changing a login would change the real company",
  "outside-system": "Nothing reaches another system from here (QuickBooks, Zoom, Lark)",
  assistant: "The database assistants read the real company",
  lapsed: "The practice session has ended, so nothing was saved. Reload to carry on in the real company",
};

/**
 * Thrown when a practice request tries to reach outside the practice world.
 * Its digest names the kind, which Next keeps through to the browser.
 */
export class PracticeRefusal extends Error {
  readonly kind: PracticeRefusalKind;
  readonly digest: string;
  constructor(kind: PracticeRefusalKind, what?: string) {
    super(`Not available in the practice company. ${REASONS[kind]}${what ? ` (${what})` : ""}.`);
    this.name = "PracticeRefusal";
    this.kind = kind;
    this.digest = `${PRACTICE_REFUSAL_DIGEST}${kind}`;
  }
}

// ── Other systems ────────────────────────────────────────────────────────────

/** For a client of another system (QuickBooks, Zoom): throws unless the request is real, before any network call. */
export async function refuseOutsideRealWorld(what: string): Promise<void> {
  const world = await worldForRequest();
  if (world !== "real") throw new PracticeRefusal(world === "refused" ? "lapsed" : "outside-system", what);
}
