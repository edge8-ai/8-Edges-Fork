// The one sequence that makes someone a member with a login, shared by an
// invitation (sendInvite, access-invite.ts) and a join link (makeJoiner,
// join.ts), so the two cannot drift (join-links spec: a joiner is made "through
// the same path sendInvite uses"). In order: their People record, found or made;
// a team row, unless they hold one already; their login, which each caller makes
// its own way (an invitation emails it or hands out a temporary password, a join
// redeems it at once); then the People record linked to a login the caller made.
//
// Nothing here asks who is calling or decides who may be added: the callers'
// planners (invitePlan, joinPlan) have answered that before the first write.
import { insertPeople, insertTeamMembers, updatePeople } from "@/kernel/identity/writes";

/** What the sequence wrote, filled in as each write lands, so a caller can take a failed one back. */
export type Landed = {
  /** Set only when this sequence inserted the People record; a record it found is never in it. */
  createdPersonId: string | null;
  teamMemberId: string | null;
  /** Set only for a login the caller's step says it made (`link: true`). */
  authUserId: string | null;
  linkedPersonId: string | null;
};

export const nothingLanded = (): Landed => ({ createdPersonId: null, teamMemberId: null, authUserId: null, linkedPersonId: null });

type Failed = { ok: false; error: string };

/** The caller's login step: its answer, and whether this login is new and People should be linked to it. */
type LoginStep = (at: { personId: string; teamMemberId: string | null }) => Promise<{ ok: true; userId: string | null; link: boolean } | Failed>;

type NewcomerInput = {
  email: string;
  fullName: string;
  /** The People record's source, when this makes one. */
  source: string;
  /** Their People record, when they have one; otherwise one is made. */
  personId: string | null;
  /** The team row to add, or null when they hold one already. */
  team: { employmentType: string; status: string } | null;
  login: LoginStep;
  landed?: Landed;
};

/**
 * Run the sequence. A failed People or team write, or a failed login step,
 * ends it with that error. A failed People link does not: the login exists by
 * then, so the caller decides (an invitation logs it, a join takes everything
 * back), and `linkError` says what went wrong.
 */
export async function addNewcomer(
  input: NewcomerInput,
): Promise<{ ok: true; personId: string; teamMemberId: string | null; userId: string | null; linkError: string | null } | Failed> {
  const landed = input.landed ?? nothingLanded();
  let personId = input.personId;
  if (!personId) {
    const { data, error } = await insertPeople({ email: input.email, full_name: input.fullName, source: input.source }).select("id").single();
    if (error) return { ok: false, error: `Could not add them to People: ${error.message}` };
    personId = data.id;
    landed.createdPersonId = data.id;
  }
  let teamMemberId: string | null = null;
  if (input.team) {
    const { data, error } = await insertTeamMembers({ person_id: personId, employment_type: input.team.employmentType, status: input.team.status })
      .select("id")
      .single();
    if (error) return { ok: false, error: `Could not add them to the team: ${error.message}` };
    teamMemberId = data.id;
    landed.teamMemberId = data.id;
  }
  const login = await input.login({ personId, teamMemberId });
  if (!login.ok) return login;
  let linkError: string | null = null;
  if (login.userId && login.link) {
    landed.authUserId = login.userId;
    const { error } = await updatePeople({ auth_user_id: login.userId }).eq("id", personId);
    if (error) linkError = error.message;
    else landed.linkedPersonId = personId;
  }
  return { ok: true, personId, teamMemberId, userId: login.userId, linkError };
}
