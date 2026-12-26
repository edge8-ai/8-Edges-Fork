import type { KindKey } from "../profile";

// Who a new opportunity goes to: a turn order per kind, read from the rota and
// whoever got the last one, so nothing has to store a pointer. Three people come
// ahead of the turn order, in this order: the one the customer asked for, the
// one already working on the same subject, and the one the company chose for the
// kind. Each only while they are in, so nothing waits on an empty desk.

/** One kind's turn order: the people on it, in order, and who got the last new one. */
export type Rota = { people: readonly string[]; last: string | null };
export type Rotas = Readonly<Record<KindKey, Rota>>;

const NOBODY: Rota = { people: [], last: null };

/**
 * The next person on the kind's rota after whoever got the last one, wrapping round and skipping
 * anyone away. Null when nobody on it is in, so the caller leaves the opportunity unassigned.
 *
 * `chosen` is the person the company sends every new one of the kind to: they get it while they are
 * on its rota and in; away, or off the rota, the turn order takes over.
 */
export function routeEnquiry(kind: KindKey, rotas: Rotas, away: readonly string[], chosen: string | null = null): string | null {
  const { people, last } = rotas[kind] ?? NOBODY;
  if (chosen !== null && people.includes(chosen) && !away.includes(chosen)) return chosen;
  if (people.length === 0) return null;
  const lastAt = last === null ? -1 : people.indexOf(last);
  for (let step = 1; step <= people.length; step++) {
    const candidate = people[(lastAt + step) % people.length];
    if (!away.includes(candidate)) return candidate;
  }
  return null;
}

/**
 * A new one about a subject someone already has an open opportunity on goes to them, whatever its
 * kind, while they are on a rota and in today. Otherwise null, and the usual order decides.
 */
export function holderTakes(holder: string | null, rotas: Rotas, away: readonly string[]): string | null {
  if (holder === null || away.includes(holder)) return null;
  return Object.values(rotas).some((rota) => rota.people.includes(holder)) ? holder : null;
}

/**
 * A new one whose customer asked for someone goes to that person, while they are on the kind's rota
 * and in today. Otherwise null, and the usual order decides.
 */
export function askedForTakes(asked: string | null, kind: KindKey, rotas: Rotas, away: readonly string[]): string | null {
  if (asked === null || away.includes(asked)) return null;
  return (rotas[kind] ?? NOBODY).people.includes(asked) ? asked : null;
}

/** An opportunity as the turn order reads it. */
export type TurnOpportunity = {
  id: string;
  kind: KindKey;
  subjectId: string | null;
  ownerId: string | null;
  createdAt: string;
  closedAt: string | null;
};

/** Whether this one went to the holder of an opportunity already open on its subject, so took no turn. */
function wentToHolder(one: TurnOpportunity, onSubject: readonly TurnOpportunity[]): boolean {
  const made = Date.parse(one.createdAt);
  return onSubject.some(
    (other) =>
      other !== one &&
      other.ownerId === one.ownerId &&
      Date.parse(other.createdAt) < made &&
      (other.closedAt === null || Date.parse(other.closedAt) > made),
  );
}

/**
 * Who had the last turn on a kind's rota: whoever holds its newest opportunity, of the people on it.
 * One that went to the holder of an open opportunity on its subject, or to the person its customer
 * asked for (`askedFor`: who was asked for, by opportunity), is left out, so it uses up nobody's
 * turn. One the person asked for did not take went by the usual order, and counts.
 */
export function lastTurn(
  kind: KindKey,
  people: readonly string[],
  newestFirst: readonly TurnOpportunity[],
  askedFor: ReadonlyMap<string, string> = new Map(),
): string | null {
  const bySubject = new Map<string, TurnOpportunity[]>();
  for (const one of newestFirst) {
    if (one.subjectId) bySubject.set(one.subjectId, [...(bySubject.get(one.subjectId) ?? []), one]);
  }
  const last = newestFirst.find(
    (one) =>
      one.kind === kind &&
      one.ownerId !== null &&
      people.includes(one.ownerId) &&
      !wentToHolder(one, one.subjectId ? (bySubject.get(one.subjectId) ?? []) : []) &&
      askedFor.get(one.id) !== one.ownerId,
  );
  return last?.ownerId ?? null;
}
