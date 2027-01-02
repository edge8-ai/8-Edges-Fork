import { peopleEmails } from "@/kernel/data/people";
import { orFallback } from "@/kernel/data/read";
import type { TeamActor } from "@/kernel/identity/team-auth";

/**
 * The actor's own address, from their own person row: the name an audit entry
 * and an uploaded document carry, and how a probation decision knows the talent
 * director. Read on the server, because an address the browser sends proves
 * nothing. Null when there is none, or when the read fails: a caller that
 * decides something by it must take null as nobody.
 *
 * It has a file to itself so that a page can ask for the address without
 * loading everything lib/data.ts reads.
 */
export async function getOwnEmail(actor: Pick<TeamActor, "personId">): Promise<string | null> {
  const emails = await orFallback(peopleEmails([actor.personId]), "[team] own email", null);
  return emails?.get(actor.personId)?.email ?? null;
}
