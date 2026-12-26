import { AsyncLocalStorage } from "node:async_hooks";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { getSessionUser } from "@/kernel/identity/session-user";
import { personIdForAuthUser } from "@/kernel/identity/access-rows";
import { peopleHolding } from "@/kernel/identity/people-holding";
import { TEAM_ASSUME_COOKIE } from "@/kernel/identity/team-assume";
import { PRACTICE_COOKIE, readPracticeCookie, registerWorldResolver, type World } from "@/kernel/identity/practice-shared";

// The practice company on the server (spec: docs/engineering/practice-company.md, "How a
// request finds its world").
//
// This module decides, once per request, which world the request belongs to,
// and registers that answer with the database client (which sends it and
// limits the flagged tables to it) and with the senders (which hold back in
// practice). Three things about it matter:
//
//   - it covers every path, /admin as well as /team;
//   - the answer is kept on the request's own store, which Next carries into
//     work deferred with after() (bindSnapshot), so deferred work stays in the
//     request's world. A request that carries the practice cookie and can't be
//     decided is refused, never treated as real;
//   - practice and a view as someone else are never on together: a request with
//     both is refused.

/** The facts one request's world is decided from. */
export type WorldFacts = {
  /** The practice cookie's raw value, or undefined when the request carries none. */
  cookie: string | undefined;
  now: number;
  /** A change sent from a page: a server action, or a request to an API route that carries a body. */
  isAction: boolean;
  /** The signed-in person's auth user id, or null. */
  userId: string | null;
  /** Whether they hold practice.enter. */
  mayEnter: boolean;
  /** Whether they are viewing the Team pages as someone else. */
  asSomeoneElse: boolean;
};

/**
 * The world for one request's facts. No cookie is real. A cookie that can't
 * put this request in the practice world (unreadable, lapsed, another
 * person's, or a person who no longer holds practice.enter) leaves a page load
 * real, but refuses a change: one sent from a practice page must never be run
 * as real. Practice beside a view as someone else is refused.
 */
export function decideWorld(f: WorldFacts): World {
  if (f.cookie === undefined) return "real";
  const cookie = readPracticeCookie(f.cookie);
  const valid = cookie !== null && cookie.lapsesAt > f.now && cookie.userId === f.userId && f.mayEnter;
  if (!valid) return f.isAction ? "refused" : "real";
  return f.asSomeoneElse ? "refused" : "practice";
}

// Reads made while deciding go through the database client, which asks for the
// world; inside the decision they are real (people, roles and grants, none of
// them flagged).
const resolving = new AsyncLocalStorage<true>();
const answers = new WeakMap<object, Promise<World>>();

/**
 * What the decision reads, none of it through a cached per-render answer. The layout's own getAccess()
 * waits on this world through the data client, so asking it here would have each wait on the other, and the
 * request would hang. The sign-in goes to the
 * auth server, not the data client, so its cache never waits on the world; the reads below run inside the
 * decision, where the world is real. practice.enter is held only through a granted role (never by rank,
 * NOT_BY_RANK), which is exactly what peopleHolding answers.
 */
export type DecisionReads = {
  sessionUserId: () => Promise<string | null>;
  personIdOf: (authUserId: string) => Promise<string | null>;
  holdersOfEnter: () => Promise<string[]>;
};
const READS: DecisionReads = {
  sessionUserId: async () => (await getSessionUser())?.id ?? null,
  personIdOf: personIdForAuthUser,
  holdersOfEnter: () => peopleHolding("practice.enter"),
};

type RequestStoreLike = { cookies: { get(name: string): { value: string } | undefined }; headers: { get(name: string): string | null } };

/** One request's world, from its cookies and headers. Exported for its test. */
export async function resolveWorld(store: RequestStoreLike, reads: DecisionReads = READS): Promise<World> {
  const cookie = store.cookies.get(PRACTICE_COOKIE)?.value;
  if (cookie === undefined) return "real";
  // The proxy doesn't run on /api, so a body sent to a route there is known by its content type.
  const isAction = store.headers.get("next-action") !== null || store.headers.get("content-type") !== null;
  return resolving.run(true, async () => {
    try {
      const userId = await reads.sessionUserId();
      const personId = userId ? await reads.personIdOf(userId) : null;
      const mayEnter = personId ? (await reads.holdersOfEnter()).includes(personId) : false;
      return decideWorld({
        cookie,
        now: Date.now(),
        isAction,
        userId,
        mayEnter,
        // A view of the Team pages as someone else carries the assume cookie.
        asSomeoneElse: store.cookies.get(TEAM_ASSUME_COOKIE) !== undefined,
      });
    } catch (err) {
      // A request that asked for the practice world is never let through as
      // real because the decision failed.
      console.error(`[practice] could not decide the world: ${err instanceof Error ? err.message : err}`);
      return "refused";
    }
  });
}

/** The current request's world, decided once per request; real outside a live request. */
export async function currentWorld(): Promise<World> {
  if (resolving.getStore()) return "real";
  const store = workUnitAsyncStorage.getStore();
  if (!store || store.type !== "request") return "real";
  let answer = answers.get(store);
  if (!answer) {
    answer = resolveWorld(store);
    answers.set(store, answer);
  }
  return answer;
}

registerWorldResolver(currentWorld);
