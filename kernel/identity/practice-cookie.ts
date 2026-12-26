// The practice company's cookie and refusal notices (docs/engineering/practice-company.md).
//
// Imports nothing, so the proxy, the client components (the account menu, the
// error screens) and the server all read the same facts.

/** The cookie that asks for the practice world. Its value names the person and when it lapses. */
export const PRACTICE_COOKIE = "practice_world";

/** A practice session lapses after this long without use, and always at midnight at the office. */
export const PRACTICE_IDLE_MINUTES = 120;
const OFFICE_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh, no daylight saving
const DAY_MS = 24 * 60 * 60 * 1000;
/** How often a page load moves the lapse time on, so not every load sets the cookie. */
const SLIDE_STEP_MS = 60 * 1000;

/**
 * The browser keeps the cookie for a week, well past its lapse time, so a
 * change sent from a practice page after it has lapsed still carries it and is
 * refused, rather than arriving with no cookie and being run as real.
 */
export const PRACTICE_COOKIE_OPTIONS = {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  maxAge: 7 * 24 * 60 * 60,
};

/** The next midnight at the office after `now`. */
export function nextOfficeMidnight(now: number): number {
  return Math.floor((now + OFFICE_OFFSET_MS) / DAY_MS) * DAY_MS + DAY_MS - OFFICE_OFFSET_MS;
}

/** When a practice session used at `now` lapses: after the idle time, or at midnight at the office, whichever is first. */
export function practiceLapsesAt(now: number): number {
  return Math.min(now + PRACTICE_IDLE_MINUTES * 60 * 1000, nextOfficeMidnight(now));
}

/** The cookie's value: version, the person's auth user id, and when it lapses. */
export function practiceCookieValue(userId: string, lapsesAt: number): string {
  return `v1.${userId}.${lapsesAt}`;
}

/** The cookie's value read back, or null when it is not one this code wrote. */
export function readPracticeCookie(value: string | undefined | null): { userId: string; lapsesAt: number } | null {
  const m = /^v1\.([0-9a-f-]{36})\.(\d{13})$/.exec(value ?? "");
  return m ? { userId: m[1], lapsesAt: Number(m[2]) } : null;
}

/**
 * Whether the browser is loading a whole page. A page already open also sends
 * GETs of its own (a refresh when the tab comes back, a prefetched link), and
 * keeps its form while it does, so those are not page loads.
 */
export function isPageLoad(method: string, secFetchDest: string | null): boolean {
  return method === "GET" && secFetchDest === "document";
}

/**
 * What the proxy does with the cookie on one request. Use by the person it
 * names moves a live session's lapse time on ("slides with use"); nobody
 * else's use does, so a cookie left in a shared browser lapses. Loading a
 * whole page after it lapsed clears it, so that page and the ones after it are
 * real. Nothing else clears it: a practice form still open in the tab must
 * send the lapsed cookie, for the resolver to refuse the change.
 */
export function slidePracticeCookie(
  value: string | undefined,
  now: number,
  { pageLoad, userId }: { pageLoad: boolean; userId: string | null },
): { set: string } | { clear: true } | null {
  if (value === undefined) return null;
  const cookie = readPracticeCookie(value);
  if (!cookie || cookie.lapsesAt <= now) return pageLoad ? { clear: true } : null;
  if (cookie.userId !== userId) return null;
  const next = practiceLapsesAt(now);
  return next - cookie.lapsesAt >= SLIDE_STEP_MS ? { set: practiceCookieValue(cookie.userId, next) } : null;
}

/** Where Enter and Leave come back to: the page they were sent from, when it is a Team or Admin page. */
export function practiceReturnPath(path: string | null | undefined, fallback = "/team/my-work"): string {
  if (typeof path !== "string" || !/^\/(team|admin)(\/[A-Za-z0-9\-_/]*)?$/.test(path) || path.includes("//")) return fallback;
  return path;
}

// ── Refusals ─────────────────────────────────────────────────────────────────

/** What the practice world cannot do, because it would leave the practice world. */
export type PracticeRefusalKind = "shared-table" | "schema" | "function" | "file" | "login" | "outside-system" | "assistant" | "lapsed";

/** The digest prefix a thrown practice refusal carries: `practice-refusal:file`. */
export const PRACTICE_REFUSAL_DIGEST = "practice-refusal:";

type Notice = { tone: "warn" | "err"; title: string; text: string };

/** What the error screen says for each refusal, in place of "Something went wrong". */
export const PRACTICE_NOTICES: Record<PracticeRefusalKind, Notice> = {
  "shared-table": {
    tone: "warn",
    title: "This can't be changed in the practice company",
    text: "It is shared with the real company, so it can be read here but not changed. Nothing was saved.",
  },
  schema: { tone: "warn", title: "This page isn't part of the practice company", text: "Only the company's own data can be reached from here. Nothing was saved." },
  function: { tone: "warn", title: "This isn't available in the practice company yet", text: "It runs a database step that isn't on the practice world's read-only list. Nothing was saved." },
  file: { tone: "warn", title: "Uploads are off in the practice company", text: "A file would be stored with the real company's, so nothing was uploaded." },
  login: { tone: "warn", title: "Logins can't be changed in the practice company", text: "A login is the real company's, so nothing was changed." },
  "outside-system": {
    tone: "warn",
    title: "Nothing is sent to another system from here",
    text: "The practice company never reaches QuickBooks, Zoom, Lark or any other system. Nothing was sent.",
  },
  assistant: { tone: "warn", title: "The assistants are off in the practice company", text: "They read the real company's data, so they aren't available here." },
  lapsed: { tone: "err", title: "Your practice session has ended", text: "The change was not made. Reload the page to carry on in the real company." },
};

/** The refusal an error digest names, or null for anything else. */
export function practiceRefusalOf(digest: string | null | undefined): PracticeRefusalKind | null {
  if (!digest?.startsWith(PRACTICE_REFUSAL_DIGEST)) return null;
  const kind = digest.slice(PRACTICE_REFUSAL_DIGEST.length);
  return Object.prototype.hasOwnProperty.call(PRACTICE_NOTICES, kind) ? (kind as PracticeRefusalKind) : null;
}
