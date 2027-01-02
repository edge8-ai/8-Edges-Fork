// Client-visible team roster. Like entities/team/lib/data.ts's directory helper, this is
// a dedicated, reviewed function with an explicit safe-column contract.
// portalRead limits the placements, and the contact details that hang off them,
// to the client's own companies. The work facts come from team_directory, which
// has no company to filter on and carries leave balances and other fields a
// client must never see: org's door answers them for the placed ids only, with
// a fixed list of columns, and no /portal code selects that view itself.

import { placedStaff } from "@/entities/org";
import { mustRows } from "@/kernel/data/read";
import type { PortalActor } from "@/kernel/identity/portal-auth";
import { byFirstName, type NamedPerson, personName } from "@/kernel/config/people-name";
import { one, type Embedded } from "@/kernel/config/embedded";
import { portalRead } from "@/entities/portal/lib/data";

// How a client sees an Edge8 staff member named (S.16.20): the display name,
// read from team_directory through the kernel helper like every other screen,
// never the legal-order full_name. org's staff questions select the name
// columns without the email (A.67), and the email is blanked here as well, so a
// staff member with no name reads "Team member" rather than showing an address.
export const staffName = (r: NamedPerson): string => personName({ ...r, email: null }, "Team member");

export type PortalTeamMember = {
  teamMemberId: string;
  name: string;
  roleTitle: string | null; // client-visible label from the assignment, not the internal position
  positionTitle: string | null;
  location: string | null;
  workSchedule: string | null;
  startDate: string | null;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  city: string | null;
  stateProvince: string | null;
  country: string | null;
};

// Contact fields don't live on team_directory (it's built for org/leave
// context, not directory contact info), so they are read from people, through
// the placement that entitles the client to them. All still directory-safe: no
// compensation, no legal/HR fields.
const CONTACT_COLUMNS = "email, phone, avatar_url, city, state_province, country";
type PersonContactRow = {
  email: string;
  phone: string | null;
  avatar_url: string | null;
  city: string | null;
  state_province: string | null;
  country: string | null;
};

// Entitlement check for nav/module visibility (design doc: "Team visible iff
// any company in scope has an active staff_assignments row"). Cheap existence
// check, separate from the full fetch so the sidebar doesn't have to load and
// discard the whole roster just to decide whether to show a link.
export async function hasAssignedStaff(actor: PortalActor): Promise<boolean> {
  if (actor.companyScope.length === 0) return false;
  const { data, error: staffAssignmentsError } = await portalRead(actor, "staff_assignments", "id")
    .eq("status", "active")
    .eq("client_visible", true)
    .limit(1);
  if (staffAssignmentsError) console.error("[portal] staff_assignments read failed:", staffAssignmentsError.message);
  return (data ?? []).length > 0;
}

// The assigned team_member ids for the actor's company scope — the shared
// derivation step other /portal modules need before reading team-scoped data
// (e.g. entities/portal/lib/time-off.ts). Time Off's scope is "assigned staff", not a
// direct company_id column, so this two-step lookup is required there too.
export async function getAssignedTeamMemberIds(actor: PortalActor): Promise<string[]> {
  if (actor.companyScope.length === 0) return [];
  // A failed read raises: "nobody is placed" would empty the client's Time Off.
  const rows = mustRows(
    await portalRead(actor, "staff_assignments", "team_member_id").eq("status", "active").eq("client_visible", true),
    "[portal] assigned staff",
  ) as unknown as { team_member_id: string }[];
  return [...new Set(rows.map((r) => r.team_member_id))];
}

export async function getAssignedTeam(actor: PortalActor): Promise<PortalTeamMember[]> {
  if (actor.companyScope.length === 0) return [];

  // The contact details hang off the placement, so the company filter that
  // limits the placements limits them too, and no person id is looked up on its
  // own. A failed read raises rather than showing no team, or a team with no
  // way to reach anybody.
  const assignments = mustRows(
    await portalRead(
      actor,
      "staff_assignments",
      `team_member_id, role_title, team_members!team_member_id(people:people!person_id(${CONTACT_COLUMNS}))`,
    )
      .eq("status", "active")
      .eq("client_visible", true),
    "[portal] team placements",
  ) as unknown as {
    team_member_id: string;
    role_title: string | null;
    team_members: Embedded<{ people: Embedded<PersonContactRow> }>;
  }[];
  if (assignments.length === 0) return [];

  const roleByMemberId = new Map(assignments.map((a) => [a.team_member_id, a.role_title]));
  const contactByMemberId = new Map(assignments.map((a) => [a.team_member_id, one(one(a.team_members)?.people)]));
  const memberIds = [...roleByMemberId.keys()];

  // org's placedStaff selects a fixed safe column list only — never leave
  // balances, employee_number, manager chain, legal entity, or leave policy.
  // A failed read raises rather than showing the client no team at all (S.19.7).
  const rows = mustRows(await placedStaff(memberIds), "[portal] team roster");

  return rows
    .map((r) => {
      const contact = contactByMemberId.get(r.id);
      return {
        teamMemberId: r.id,
        name: staffName(r),
        roleTitle: roleByMemberId.get(r.id) ?? null,
        positionTitle: r.position_title,
        location: r.location,
        workSchedule: r.work_schedule,
        startDate: r.start_date,
        email: contact?.email ?? null,
        phone: contact?.phone ?? null,
        avatarUrl: contact?.avatar_url ?? null,
        city: contact?.city ?? null,
        stateProvince: contact?.state_province ?? null,
        country: contact?.country ?? null,
      };
    })
    .sort((a, b) => byFirstName(a.name, b.name));
}
