import type { Fetched, PropertySource, Query, SourceGet } from "@/entities/property/lib/source";

// PropertyMe's API, read only: every request is a GET. Never throws; every outcome is a value the
// sync can count.
//
// - 401: ask for a new token once and retry once; a second 401 is "reconnect".
// - 429, 5xx and network errors: at most two retries, after 2 s then 8 s, honouring Retry-After,
//   and never past the caller's deadline.
// - `Timestamp` is an int64 change counter. JSON numbers lose precision past 2^53, so responses are
//   parsed keeping every `Timestamp` as its digit string.

const API = "https://app.propertyme.com/api";
const BACKOFF_MS = [2_000, 8_000];

/**
 * JSON.parse that keeps each `Timestamp` exactly, as a string of digits. Node hands a reviver the
 * number's source text (`context.source`); where an engine does not, the key is quoted before
 * parsing instead. Quoting by pattern is safe here because a `"Timestamp":` inside a JSON string is
 * escaped (`\"Timestamp\":`) and so never matches.
 */
export function parseKeepingTimestamps(text: string): unknown {
  let sawSource = false;
  const parsed = JSON.parse(text, function (this: unknown, key: string, value: unknown, context?: { source?: string }) {
    if (context && typeof context.source === "string") sawSource = true;
    if (key === "Timestamp" && typeof value === "number" && context?.source) return context.source;
    return value;
  } as (this: unknown, key: string, value: unknown) => unknown);
  if (sawSource || !/"Timestamp"\s*:\s*\d/.test(text)) return parsed;
  return JSON.parse(text.replace(/"Timestamp"(\s*):(\s*)(\d+)/g, '"Timestamp"$1:$2"$3"'));
}

function urlFor(path: string, query: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) params.set(k, String(v));
  const qs = params.toString();
  return `${API}${path}${qs ? `?${qs}` : ""}`;
}

function retryAfterMs(res: Response): number | null {
  const h = res.headers.get("retry-after");
  if (!h) return null;
  const secs = Number(h);
  if (Number.isFinite(secs)) return secs * 1000;
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const propertyMeReader: PropertySource["reader"] = (token) => {
  const ask = async (force: boolean): Promise<{ accessToken: string } | { failed: string }> => {
    try {
      return { accessToken: await token({ force }) };
    } catch (err) {
      return { failed: err instanceof Error ? err.message : String(err) };
    }
  };
  const get: SourceGet = async <T = unknown[]>(path: string, query: Query, opts: { deadline: number }): Promise<Fetched<T>> => {
    let auth = await ask(false);
    if ("failed" in auth) return { ok: false, error: auth.failed, retryable: false };

    let refreshed = false;
    let attempt = 0;
    for (;;) {
      let res: Response | null = null;
      let networkError: string | null = null;
      try {
        res = await fetch(urlFor(path, query), {
          headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: "application/json" },
          cache: "no-store",
        });
      } catch (err) {
        networkError = err instanceof Error ? err.message : "network error";
      }

      if (res?.status === 401) {
        if (refreshed) return { ok: false, error: "reconnect", status: 401, retryable: false };
        refreshed = true;
        const again = await ask(true);
        if ("failed" in again) return { ok: false, error: "reconnect", status: 401, retryable: false };
        auth = again;
        continue;
      }

      if (res?.ok) {
        const text = await res.text();
        try {
          return { ok: true, data: parseKeepingTimestamps(text) as T };
        } catch {
          return { ok: false, error: `unparseable response from ${path}`, status: res.status, retryable: false };
        }
      }

      const retryable = networkError !== null || (res !== null && (res.status === 429 || res.status >= 500));
      const error = networkError ?? `HTTP ${res?.status} from ${path}`;
      if (!retryable || attempt >= BACKOFF_MS.length) return { ok: false, error, status: res?.status, retryable };
      const wait = Math.max(BACKOFF_MS[attempt], (res && retryAfterMs(res)) ?? 0);
      if (Date.now() + wait >= opts.deadline) return { ok: false, error: `${error} (no time left to retry)`, status: res?.status, retryable };
      attempt += 1;
      await sleep(wait);
    }
  };
  return get;
};
