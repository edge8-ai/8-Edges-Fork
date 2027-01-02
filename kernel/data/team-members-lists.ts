// The named lists of company_os.team_members (I2.335): which members there are,
// where team-members.ts answers what is known about ones the caller already
// has. The rules are the same: one fixed column list each, a failed read is
// raised, an address is named in the read that brings it, and a wider question
// is a new read rather than a wider one.
//
// Every list has to be told two things, and neither has a default (a list named
// for contractors has said the second). `statuses`
// says whose memberships count: the table keeps everyone who ever left, so a
// forgotten filter offers them all. `employment` says whether contractors do:
// reviews, probation and leave are for employees only. Name a set of statuses
// from kernel/identity/team-statuses.ts, spell one that answers a question of
// your own, or say "any".
//
// `ids` narrows a list to the members given, which is how to ask which of them
// still work here; an empty or undefined `ids` means nobody, never everybody.
// Somebody whose person record is archived is still listed: the current team
// without them is listCurrentTeamPeople (kernel/identity/team-people.ts).
//
// A list is read to its end a page at a time and comes back in the order of its
// ids, so sort what you show. For more about the members found, take their ids
// to team-members.ts.
import { NAME_FIELDS } from "@/kernel/config/people-name";
import { companyOs } from "@/kernel/data/supabase";
import { mustCount, mustPages, mustPagesIn } from "@/kernel/data/read";
import { memberColumns, type MemberColumn, type MemberWith, type PersonColumn, type Statuses } from "@/kernel/data/team-members";
import { LEAVER_STATUSES } from "@/kernel/identity/team-statuses";

/** "employees" is everyone but contractors: part-timers, interns, temps and advisors are in it. */
export type Employment = "any" | "employees" | "contractors" | "full_time";
type Who = { statuses: Statuses; employment: Employment };
type Which = Who & { ids?: readonly string[] | undefined };

function select(columns: string, { statuses, employment }: Who) {
  const all = companyOs.from("team_members").select<string, Record<string, unknown>>(columns);
  const counted = statuses === "any" ? all : all.in("status", [...statuses]);
  if (employment === "any") return counted;
  if (employment === "employees") return counted.neq("employment_type", "contract");
  return counted.eq("employment_type", employment === "contractors" ? "contract" : "full_time");
}
type Query = ReturnType<typeof select>;

function list<C extends MemberColumn = never, P extends PersonColumn = never>(
  what: string,
  own: readonly C[],
  person: readonly P[] = [],
  narrow: (query: Query) => Query = (query) => query,
) {
  const columns = memberColumns(own, person);
  const label = `[team members] ${what}`;
  return (which: Which): Promise<MemberWith<C, P>[]> => {
    const { ids = [], ...who } = which;
    // Asked of the key and not of its value: `ids: found.get(person)` is
    // undefined for someone who is not on the team, and must find nobody.
    if (!("ids" in which)) return mustPages<MemberWith<C, P>>(label, (from, to) => narrow(select(columns, who)).order("id").range(from, to));
    return mustPagesIn<MemberWith<C, P>>([...new Set(ids)], label, (slice, from, to) =>
      narrow(select(columns, who).in("id", slice)).order("id").range(from, to),
    );
  };
}

/** Which members there are, or which of `ids` still are. */
export const listTeamMemberIds = list("ids", []);

/** The person behind each. */
export const listTeamMemberPeople = list("people of a list", ["person_id"]);

/** Each by name, with their address: for a picker. Send the browser the shown name, not the row. */
export const listTeamMemberNamesWithEmail = list("list of names", [], NAME_FIELDS);

/** Who reports to whom. */
export const listReportingLines = list("reporting lines", ["manager_id", "status"]);

/** Where each works: for the choices of a form. */
export const listWorkLocations = list("work locations", ["work_location"]);

/** Who joined and who left, and when: for counting. */
export const listEmploymentDates = list("employment dates", ["status", "start_date", "end_date"]);

/** The leave policy each is on, by id. */
export const listTeamMemberLeavePolicies = list("leave policies of a list", ["leave_policy_id"]);

/** The members on one leave policy, by name. */
export const listLeavePolicyMembersWithEmail = (policyId: string, which: Which) =>
  list("members on a leave policy", [], NAME_FIELDS, (query) => query.eq("leave_policy_id", policyId))(which);

/** What the whole company may see of each: no address, and the name on record. Widening it shows more of everybody to everybody. */
export const listTeamDirectory = list(
  "directory", ["manager_id", "work_location", "department_id", "position_id"], ["full_name", "preferred_name", "avatar_url"],
);

/** Each with what the org chart draws. The address is there only for personName() to fall back to. */
export const listOrgChartWithEmail = list(
  "org chart",
  ["person_id", "manager_id", "employment_type", "work_location", "department_id", "position_id"],
  [...NAME_FIELDS, "avatar_url"],
);

/** Members whose stage is probation, with what a decision about it needs. */
export const listProbationsWithEmail = list(
  "list of probations",
  ["person_id", "manager_id", "start_date", "probation_ends_on", "department_id", "position_id"],
  NAME_FIELDS,
  (query) => query.eq("employment_stage", "probation"),
);

/** The contractors, for the admin list of them. The name answers the question about employment, so only the statuses are asked for. */
export const listContractorsWithEmail = (which: Omit<Which, "employment">) =>
  list(
    "contractors", ["person_id", "status", "start_date", "department_id", "position_id"], NAME_FIELDS,
  )({ ...which, employment: "contractors" });

/** Members in an onboarding stage, and anyone who started on or after `startedSince` whatever their stage says. */
export const listTeamMemberIdsInOnboarding = (startedSince: string, which: Which) =>
  list("ids in onboarding", [], [], (query) => query.or(`employment_stage.in.(pre_boarding,probation),start_date.gte.${startedSince}`))(which);

/** Members who started on or after `startedSince`, with why any of them left: for the hiring outcomes and nothing else (people-private-reads.test.ts). */
export const listHiresWithEmailAndLeavingNotes = (startedSince: string, which: Which) =>
  list(
    "hires with leaving notes",
    ["status", "employment_stage", "start_date", "end_date", "probation_ends_on", "termination_reason", "termination_note"],
    NAME_FIELDS,
    (query) => query.gte("start_date", startedSince),
  )(which);

/** The direct reports of any of these managers, who are given by team member id. No managers means nobody. */
export function listReportsWithEmail(managerIds: readonly string[], who: Who): Promise<MemberWith<never, (typeof NAME_FIELDS)[number]>[]> {
  const columns = memberColumns([], NAME_FIELDS);
  return mustPagesIn<MemberWith<never, (typeof NAME_FIELDS)[number]>>([...new Set(managerIds)], "[team members] reports", (slice, from, to) =>
    select(columns, who).in("manager_id", slice).order("id").range(from, to),
  );
}

/** How many people's last day was on or after `day`, contractors included. */
export async function countLeaversSince(day: string): Promise<number> {
  return mustCount(
    await companyOs.from("team_members").select("id", { count: "exact", head: true }).in("status", LEAVER_STATUSES).gte("end_date", day),
    "[team members] leavers",
  );
}
