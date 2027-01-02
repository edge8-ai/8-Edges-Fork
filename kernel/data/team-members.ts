// The named reads of company_os.team_members, by key: one engagement of one
// person, with its dates, its manager and how it ended. It had been read from
// 140 places with a column list spelled at each (I2.335). As in people.ts, each
// read has a name and one fixed list, and a caller picks the narrowest that
// answers its question. Lists of the team are in team-members-lists.ts; who is
// on the team now, as people, is kernel/identity/team-people.ts.
//
// Two keys reach a row. `id` is one engagement; `person_id` is the human, who
// may have had several. So a read by id answers a map of rows, and a read by
// person answers everything found for each person and leaves the caller to say
// which engagement it means.
//
// These rules hold for every read here, and team-members.test.ts proves them:
//
//   - A failed read is raised (ReadFailure), never an empty map. A caller whose
//     page can do without the answer names its fallback with orFallback.
//   - A read by id answers for whoever the id points at, ended or not, because
//     a record still has to name them. It is no proof that they work here.
//   - A read by person has to be told which statuses count, and there is no
//     default: a forgotten filter would take someone who left for one of the
//     team. Name a set from kernel/identity/team-statuses.ts, or "any". To ask
//     the same of ids, use a list with `ids`.
//   - A read that brings the person's address says so in its name (Email), or
//     is a whole record held to one page. Contract dates and the reason someone
//     left have reads of their own. No read here answers with `permissions`:
//     what someone may do is asked of kernel/identity/access.ts.
//
// The person's own columns come under `people`, which is the key the callers
// and their fixtures already used. Departments, positions and leave policies
// come back as ids, because org and time-off own those tables: ask their doors
// for the names. To widen a read is to widen it for every caller; add a new one
// instead.
import { NAME_FIELDS, NAME_ONLY_FIELDS } from "@/kernel/config/people-name";
import { companyOs } from "@/kernel/data/supabase";
import { mustPagesIn } from "@/kernel/data/read";
import type { PersonRow } from "@/kernel/data/people";
import type { Tables } from "@/kernel/data/supabase/database.types";

type TeamMemberRow = Tables<{ schema: "company_os" }, "team_members">;
export type MemberColumn = Exclude<keyof TeamMemberRow & string, "id">;
export type PersonColumn = Exclude<keyof PersonRow & string, "id">;

/** A row with these columns of the member and, when any are named, these of the person behind them. */
export type MemberWith<C extends MemberColumn, P extends PersonColumn> = { id: string } & Pick<TeamMemberRow, C> &
  ([P] extends [never] ? unknown : { people: Pick<PersonRow, P> | null });

/** Which memberships count: the statuses named, or every one, ended ones included. */
export type Statuses = readonly string[] | "any";

type Ids = readonly (string | null | undefined)[];
const distinct = (ids: Ids) => [...new Set(ids.filter((id): id is string => !!id))];

/** The select for these columns of the member and these of the person behind them. The lists build theirs with it too. */
export const memberColumns = (own: readonly MemberColumn[], person: readonly PersonColumn[]): string =>
  ["id", ...own, ...(person.length > 0 ? [`people:people!team_members_person_id_fkey(${person.join(", ")})`] : [])].join(", ");

// The row type is taken from the column lists themselves, so the two cannot drift.
function byId<C extends MemberColumn = never, P extends PersonColumn = never>(what: string, own: readonly C[], person: readonly P[] = []) {
  const columns = memberColumns(own, person);
  return async (ids: Ids): Promise<Map<string, MemberWith<C, P>>> => {
    const rows = await mustPagesIn<MemberWith<C, P>>(distinct(ids), `[team members] ${what}`, (slice, from, to) =>
      companyOs.from("team_members").select<string, Record<string, unknown>>(columns).in("id", slice).order("id").range(from, to),
    );
    return new Map(rows.map((row) => [row.id, row]));
  };
}

/** Whose engagement each one is. One id: personIdOfTeamMember (kernel/identity/team-people.ts). */
export const teamMemberPeople = byId("people", ["person_id"]);

export const teamMemberStatuses = byId("statuses", ["status"]);

export const teamMemberEmploymentTypes = byId("employment types", ["employment_type"]);

/** Whether they work here and on what footing, read together for a check that needs both. */
export const teamMemberStandings = byId("standings", ["status", "employment_type"]);

/** Their manager, as a team member id. */
export const teamMemberManagers = byId("managers", ["manager_id"]);

export const teamMemberDepartments = byId("departments", ["department_id"]);

export const teamMemberPositions = byId("positions", ["position_id"]);

export const teamMemberLevels = byId("career levels", ["career_level", "career_track"]);

export const teamMemberStartDates = byId("start dates", ["start_date"]);

export const teamMemberProbationEnds = byId("probation ends", ["probation_ends_on"]);

/**
 * Whether they are on probation, and until when. For someone who left, the
 * stage can say why (failed probation, a withdrawn or declined offer), so ask it
 * a question and do not show it whole.
 */
export const teamMemberProbations = byId("probations", ["employment_stage", "probation_ends_on"]);

/**
 * The subject of a probation decision: who they are, who decides, when they
 * started, and where the probation stands. The stage is private for the reason
 * given above. Whose record it is, and what job they do, are reads of their own.
 */
export const teamMemberProbationSubjectsWithEmail = byId(
  "probation subjects",
  ["manager_id", "start_date", "employment_stage", "probation_ends_on"],
  NAME_FIELDS,
);

export const teamMemberContractDates = byId("contract dates", ["contract_start_date"]);

/** The leave policy they are on, by id. What it allows is time-off's to say. */
export const teamMemberLeavePolicies = byId("leave policies", ["leave_policy_id"]);

/** What to call them, without their address: for a name shown to someone who may not see it. Read with personName(). */
export const teamMemberNames = byId("names", [], NAME_ONLY_FIELDS);

/** What to call them, with the address personName() falls back to. Only where the reader may see it. */
export const teamMemberNamesWithEmail = byId("names with email", [], NAME_FIELDS);

/** What to greet them by in a message to them, and where it goes. Read with greetingName(). */
export const teamMemberGreetingsWithEmail = byId("greetings", [], [...NAME_FIELDS, "first_name"]);

/** Their address exactly as stored, placeholders included. */
export const teamMemberEmails = byId("emails", [], ["email"]);

/** The parts a shown name is built from, for a form that changes one of them. A failed read must stop the write. */
export const teamMemberNameParts = byId("name parts", [], ["first_name", "last_name", "preferred_name"]);

/** What a team member sees of themselves, private details included: for their own profile and nobody else's (people-private-reads.test.ts). */
export const teamMemberOwnProfiles = byId(
  "own profiles",
  ["employee_number", "employment_type", "work_location", "status", "start_date", "manager_id", "employment_stage", "probation_ends_on", "department_id", "position_id"],
  [
    "display_name", "preferred_name", "full_name", "email", "phone", "gender",
    "emergency_contact_name", "emergency_contact_phone", "avatar_url", "github_login", "metadata",
  ],
);

/** The record HR edits, with why and how someone left: for the admin team list and nothing else (people-private-reads.test.ts). */
export const teamMemberAdminRecords = byId(
  "admin records",
  [
    "employee_number", "employment_type", "employment_stage", "work_location", "career_level", "status", "start_date", "contract_start_date",
    "probation_ends_on", "end_date", "termination_reason", "termination_note", "created_at", "person_id", "manager_id", "position_id", "department_id",
  ],
  ["display_name", "full_name", "first_name", "last_name", "preferred_name", "email", "phone", "auth_user_id", "city", "country", "linkedin_url"],
);

type OfPeople = { statuses: Statuses };

function rowsOfPeople<C extends keyof TeamMemberRow & string>(what: string, columns: readonly C[], personIds: Ids, { statuses }: OfPeople) {
  return mustPagesIn<Pick<TeamMemberRow, C>>(distinct(personIds), `[team members] ${what}`, (slice, from, to) => {
    const query = companyOs.from("team_members").select<string, Record<string, unknown>>(columns.join(", ")).in("person_id", slice);
    return (statuses === "any" ? query : query.in("status", [...statuses])).order("id").range(from, to);
  });
}

function grouped<R extends { person_id: string }, V>(rows: readonly R[], value: (row: R) => V): Map<string, V[]> {
  const out = new Map<string, V[]>();
  for (const row of rows) out.set(row.person_id, [...(out.get(row.person_id) ?? []), value(row)]);
  return out;
}

/** Which of these people hold a membership in one of the statuses. Archived people count; currentTeamPersonIds (kernel/identity/team-people.ts) leaves them out. */
export async function personIdsWithMembership(personIds: Ids, of: OfPeople): Promise<Set<string>> {
  return new Set((await rowsOfPeople("people with a membership", ["person_id"], personIds, of)).map((row) => row.person_id));
}

/** Each person's team member ids. Someone with none is missing from the map. */
export async function teamMemberIdsOfPeople(personIds: Ids, of: OfPeople): Promise<Map<string, string[]>> {
  return grouped(await rowsOfPeople("ids of people", ["id", "person_id"], personIds, of), (row) => row.id);
}

/** Each person's engagements with the status and type of each: for a check that allows only some of them. */
export async function teamStandingsOfPeople(personIds: Ids, of: OfPeople): Promise<Map<string, Pick<TeamMemberRow, "id" | "person_id" | "status" | "employment_type">[]>> {
  return grouped(await rowsOfPeople("standings of people", ["id", "person_id", "status", "employment_type"], personIds, of), (row) => row);
}

/** On what footing each person works here. */
export async function employmentTypesOfPeople(personIds: Ids, of: OfPeople): Promise<Map<string, string[]>> {
  return grouped(await rowsOfPeople("employment types of people", ["person_id", "employment_type"], personIds, of), (row) => row.employment_type);
}
