// "Who approves this person's leave?" — one answer, used by every surface that
// routes or gates a leave decision (docs/plans/2026-08-12-client-manager-time-off-approval.md).
//
// Edge8 staff placed at a client are managed day to day by someone at the
// client. The order is: the client manager named on their active placement,
// else their Edge8 manager, else nobody. Approval power comes from being that
// named client manager, never from a portal role — a client admin with no
// placements naming them decides nothing.
//
// Every lookup inside the resolver raises on a failed read (S.19.5). Each step
// falls through to the next when the answer is "nobody", so a failed client
// placement read used to answer "no client manager" and hand the decision to
// the Edge8 manager: the wrong person, with the power to decide. The callers
// catch the failure and refuse, or route to the admins, who may decide anything.

import { companyOs } from "@/kernel/data/supabase";
import { peopleEmails, peopleGreetingsWithEmail } from "@/kernel/data/people";
import { mustRows, orFallback, ReadFailure } from "@/kernel/data/read";
import { teamMemberManagers, teamMemberStatuses } from "@/kernel/data/team-members";
// staff_assignments is company-os's table; its door hands back the builder so
// the filters below stay here (design §4).
import { clientManagerPlacementOf, membersManagedBy } from "@/entities/contacts";
import { type GreetedPerson, greetingName, personName } from "@/kernel/config/people-name";
import { personIdOfTeamMember } from "@/kernel/identity/team-people";

export type LeaveApprover = {
  kind: "client" | "edge8";
  personId: string;
  email: string;
  displayName: string;
  // Set only for kind "client": the company whose placement names them.
  companyId: string | null;
};

type PersonRow = GreetedPerson & { id: string; email: string };

// The approver as named to the employee and in the client watchers' emails:
// the name to show, then their given name, then the caller's word. The chain
// before S.16 tried first_name before the email (S.16.22). A client-side
// approver's name reaches the client's watchers, so it never falls back to an
// address: "Client manager" (S.16.26). An Edge8 approver is named only to
// staff, where the address is the last resort.
const approverName = (p: PersonRow, fallback: string) => personName({ ...p, email: null }, null) ?? greetingName(p, fallback);

async function person(id: string | null): Promise<PersonRow | null> {
  if (!id) return null;
  return (await peopleGreetingsWithEmail([id])).get(id) ?? null;
}

// The client manager named on this member's active placement, if any. A member
// placed at two clients at once is not a case we have; if it ever happens the
// oldest active placement wins, deterministically.
async function clientManagerFor(
  teamMemberId: string,
): Promise<{ personId: string; companyId: string } | null> {
  const { data, error } = await clientManagerPlacementOf(teamMemberId);
  if (error) throw new ReadFailure("[time-off] client manager placement", error.message);
  const row = (data ?? [])[0];
  if (!row?.client_manager_person_id) return null;
  return { personId: row.client_manager_person_id, companyId: row.company_id };
}

/** Who approves this member's leave, or null for nobody. Raises when a read fails, rather than guessing. */
export async function resolveLeaveApprover(teamMemberId: string): Promise<LeaveApprover | null> {
  const client = await clientManagerFor(teamMemberId);
  if (client) {
    const p = await person(client.personId);
    if (p?.email) {
      return {
        kind: "client",
        personId: p.id,
        email: p.email,
        displayName: approverName(p, "Client manager"),
        companyId: client.companyId,
      };
    }
  }

  const managerId = (await teamMemberManagers([teamMemberId])).get(teamMemberId)?.manager_id;
  if (!managerId) return null;

  const p = await person(await personIdOfTeamMember(managerId));
  if (!p?.email) return null;
  return { kind: "edge8", personId: p.id, email: p.email, displayName: approverName(p, p.email), companyId: null };
}

// Other people to keep in the loop on a client-approved request: the client's
// active portal admins (visibility only, they cannot decide). Excludes the
// approver themselves. Empty for Edge8-approved leave.
export async function clientWatcherEmails(approver: LeaveApprover): Promise<string[]> {
  if (approver.kind !== "client" || !approver.companyId) return [];

  const { data, error } = await companyOs
    .from("portal_members")
    .select("person_id")
    .eq("company_id", approver.companyId)
    .eq("status", "active")
    .eq("role", "admin");
  if (error) console.error("[time-off] client portal admins", error);
  const ids = ((data ?? []) as { person_id: string }[])
    .map((r) => r.person_id)
    .filter((id) => id !== approver.personId);
  if (ids.length === 0) return [];

  const people = await orFallback(peopleEmails(ids), "[time-off] watcher emails", new Map());
  return [...people.values()].map((p) => p.email).filter((e) => !!e);
}

// The team_member ids whose active placement names this person as client
// manager, restricted to companies the caller already has in scope. The gate
// for every client-side decision: scope first, then the request id. A failed
// read raises: "nobody" would hide a client manager's queue from them.
export async function teamMemberIdsManagedBy(
  personId: string,
  companyScope: string[],
): Promise<string[]> {
  if (companyScope.length === 0) return [];
  const rows = mustRows(await membersManagedBy(personId, companyScope), "[time-off] members managed by");
  return [...new Set(rows.map((r) => r.team_member_id))];
}

/**
 * Whether this team member leads the organisation: active, with no manager
 * above them. Leave is decided by somebody else, always, except for this one
 * person, because above them there is nobody to ask (the CEO). The rule is the
 * org chart's, not a name: whoever the chart puts at the top holds it, which is
 * one person today and follows the chart when it changes. A failed read answers
 * false, the restrictive side: the request then waits on the admins, and nobody
 * gains a self-approval from a database hiccup.
 */
export async function leadsTheOrg(teamMemberId: string): Promise<boolean> {
  const reads = Promise.all([teamMemberManagers([teamMemberId]), teamMemberStatuses([teamMemberId])]);
  const found = await orFallback(reads, "[time-off] leads the org", null);
  if (!found) return false;
  const [managers, statuses] = found;
  // Nobody on file is not somebody without a manager.
  return managers.get(teamMemberId)?.manager_id === null && statuses.get(teamMemberId)?.status === "active";
}
