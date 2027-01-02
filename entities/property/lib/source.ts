// What Property asks of the system an agency already runs on, whichever one it is.
//
// An adapter (adapters/<system>/) says how that system answers: its paths, its page and cursor
// parameters, its login, and how each of its records becomes a row of ours. Everything else (when
// to read, what to write, how far a cursor may move) is lib/sync.ts and knows no system.

export type Query = Record<string, string | number | boolean>;
export type Fetched<T> = { ok: true; data: T } | { ok: false; error: string; status?: number; retryable: boolean };
/** One read of the system. Never throws. The error "reconnect" means the login was refused, and ends the run. */
export type SourceGet = <T = unknown[]>(path: string, query: Query, opts: { deadline: number }) => Promise<Fetched<T>>;

export type SourceRow = Record<string, unknown> & { id: string };
export type Mapped = { ok: true; row: SourceRow } | { ok: false; reason: string };

export type CopyTable =
  | "property_members" | "property_contacts" | "property_units" | "property_tenancies"
  | "property_inspections" | "property_jobs" | "property_tasks";
export type Resource =
  | "members" | "contacts" | "units" | "units_archived" | "tenancies" | "balances" | "inspections" | "jobs" | "tasks"
  | "inspections_history" | "jobs_history";
/** Work that runs by the calendar, not on every run. Each keeps when it last finished beside the resources' cursors. */
export type CursorName = Resource | "sweep" | "reconcile";
export type HashColumn = "content_hash" | "balance_hash";

/**
 * delta: what changed since the cursor. full: everything, compared by hash. patch: everything, but only
 * columns of rows another resource wrote. paged and windowed: a list read page by page, the second a
 * range of dates at a time.
 */
export type Mode = "delta" | "full" | "patch" | "paged" | "windowed";
export type Spec = {
  resource: Resource;
  path: string;
  mode: Mode;
  table: CopyTable;
  /** `zone` is where the agency works, for a system that writes local times without saying so. */
  map: (record: unknown, zone: string) => Mapped;
  query?: Query;
  /** The feed drops rows as they age, so the sweep must not read a missing row as gone. */
  partialFeed?: true;
  /** Adds rows it does not have and leaves the ones it has alone. */
  insertOnly?: true;
  /** Read whole on every run, so a row is written only when its hash differs from the stored one. */
  compare?: HashColumn;
  /** A paged read that later runs narrow to what changed since their last one; without it, paged is a one-time first load. */
  sinceParam?: string;
  /** A windowed read's parameters, and the widest range the system answers. */
  window?: { days: number; from: string; to: string };
};

/** The records a feed only reaches back so far for, so that each open one is asked about by itself. */
export type OpenTable = "property_inspections" | "property_jobs" | "property_tasks";

/** What the agency counts, to put its own system's count beside the copy's. */
export type Measure = "units" | "vacant" | "tenancies" | "owners" | "tenants";

/** One request to the system's token endpoint. */
export type TokenGrant =
  | { grant_type: "authorization_code"; code: string; code_verifier: string }
  | { grant_type: "refresh_token"; refresh_token: string };

/** An access token for this run. `force`: the last one was refused, so get another. */
export type AccessToken = (opts: { force: boolean }) => Promise<string>;

export type PropertySource = {
  /** The key of its row in property_connections. */
  id: string;
  /** Its name in messages. */
  name: string;
  /** What a run reads, in the order it reads it. */
  specs: readonly Spec[];
  dialect: {
    pageSize: number;
    offset: string;
    limit: string;
    /** The parameter a delta read sends its cursor in. */
    since: string;
    /** A record's id as the system names it, to drop one that two pages both returned. */
    idOf: (record: unknown) => unknown;
  };
  /** Where one record is asked for by its id, answering 404 when the system no longer has it. */
  record: Record<OpenTable, (id: string) => string>;
  /** The list that holds each count, or null when the system has none that counts the same thing. */
  counts: readonly { measure: Measure; name: string; list: string | null }[];
  login: {
    /** The environment variables it needs, by name. */
    variables: readonly string[];
    scope: string;
    authorizeUrl: (state: string, codeChallenge: string) => string;
    postToken: (grant: TokenGrant) => Promise<{ status: number; body: string }>;
  };
  /** Reads with an access token from `token`, which throws when there is none to be had; asks it once more with `force` when the system refuses one. */
  reader: (token: AccessToken) => SourceGet;
};
