// The ONLY sanctioned path for /team code to read company_os. Every /team page
// and server action must go through here (or an equally-scoped helper) rather
// than importing the service-role `companyOs` client directly — a lint rule
// enforces that ban. The service-role key bypasses RLS, so a single unscoped
// query would leak the whole company; funnelling reads through one helper that
// injects the actor's scope filter makes that structurally impossible.

import { companyOsUntyped } from "@/kernel/data/supabase";
import { sharedSpark, sharedSparks } from "@/entities/ideas";
import { openRequisitions } from "@/entities/hiring";
import { sensitiveRecordOf } from "@/entities/contacts";
import type { TeamActor } from "@/kernel/identity/team-auth";
import { one } from "@/kernel/config/embedded";
import { peopleMetadata } from "@/kernel/data/people";
import { mustRows, orError, orFallback, ReadFailure } from "@/kernel/data/read";
import { teamMemberOwnProfiles, teamMemberStartDates } from "@/kernel/data/team-members";
import { listOrgChartWithEmail, listTeamDirectory } from "@/kernel/data/team-members-lists";
import { legalName, type NamedPerson, personName, UNNAMED } from "@/kernel/config/people-name";
import { getManagerPerson } from "@/kernel/identity/manager";
// Types only. This file is team's door, and a value from org or time-off would
// make every install of team need them too, so what a job, a department or a
// leave policy is called is asked through a function the caller hands in.
import type { OrgEntry, OpenRole, PlacesOfMembers } from "@/entities/org";
import { CURRENT_TEAM_STATUSES } from "@/kernel/identity/team-statuses";
import { type SensitiveRow } from "@/entities/crm";
// The org-chart and open-role shapes describe the company's own rows and live
// in entities/org (RS-09) so the admin OrgChart, which sits below /team, can
// render them without importing upward. Re-exported so team's own importers
// keep reading them from here.
export type { OrgEntry, OpenRole } from "@/entities/org";
import { updatePeople } from "@/kernel/identity/writes";

// Tables /team may read, and the column + scope each is filtered on. A table not
// listed here cannot be read from /team. Expand this deliberately, one table per
// slice, always with an explicit scope key. `team_member` filters by
// actor.teamMemberScope; `person` by actor.personScope.
type ScopeKind = "team_member" | "person";
/** The tables /team may read through teamRead. */
type ScopedTable = "time_off" | "ideas" | "onboarding_plans" | "onboarding_tasks" | "equipment" | "equipment_requests";

const SCOPE_ALLOWLIST: Record<ScopedTable, { column: string; scope: ScopeKind }> = {
  time_off: { column: "team_member_id", scope: "team_member" },
  ideas: { column: "person_id", scope: "person" },
  onboarding_plans: { column: "team_member_id", scope: "team_member" },
  onboarding_tasks: { column: "team_member_id", scope: "team_member" },
  // Equipment is scoped on the CURRENT holder, so an employee sees only what
  // they are holding right now — never the register, and never an item they
  // handed back (its custody row stays, but the item is someone else's).
  equipment: { column: "current_holder_id", scope: "person" },
  equipment_requests: { column: "person_id", scope: "person" },
};

function scopeIds(actor: TeamActor, scope: ScopeKind): string[] {
  return scope === "team_member" ? actor.teamMemberScope : actor.personScope;
}

// Scoped read: returns a query builder already filtered to the actor's scope.
// Chain further .eq/.order/.limit as needed; the scope filter cannot be removed.
export function teamRead(actor: TeamActor, table: keyof typeof SCOPE_ALLOWLIST, select: string) {
  const cfg = SCOPE_ALLOWLIST[table];
  if (!cfg) throw new Error(`teamRead: '${table}' is not in the /team scope allowlist`);
  return companyOsUntyped.from(table).select(select).in(cfg.column, scopeIds(actor, cfg.scope));
}

// The actor's OWN employment summary (self-scoped by construction: filtered on
// actor.teamMemberId, which comes from the JWT-derived actor, never client input).
// Department/position/manager are reference labels, safe for the employee to see.
type PersonLite = NamedPerson & {
  email: string;
  phone: string | null;
  gender: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  avatar_url: string | null;
  github_login: string | null;
  metadata: Record<string, unknown> | null;
};
type ManagerName = NamedPerson;
// The employee-safe slice of people.metadata (populated from the Airtable
// import). Full DOB / bank / ID live in people_sensitive, never here.
export type ProfileExtras = {
  hometown: string | null;
  education: string | null;
  hobbies: string[];
  personalEmail: string | null;
  birthMonth: number | null;
  birthDay: number | null;
};
export type OwnProfile = {
  id: string;
  employee_number: string | null;
  employment_type: string | null;
  work_location: string | null;
  status: string | null;
  start_date: string | null;
  employmentStage: string | null;
  probationEndsOn: string | null;
  person: PersonLite | null;
  avatarUrl: string | null;
  departmentName: string | null;
  positionTitle: string | null;
  managerName: string | null;
  extras: ProfileExtras;
};

function extrasOf(metadata: Record<string, unknown> | null): ProfileExtras {
  const m = metadata ?? {};
  const asStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
  const asNum = (v: unknown): number | null => (typeof v === "number" ? v : null);
  return {
    hometown: asStr(m.hometown),
    education: asStr(m.education),
    hobbies: Array.isArray(m.hobbies) ? (m.hobbies as unknown[]).filter((h): h is string => typeof h === "string") : [],
    personalEmail: asStr(m.personal_email),
    birthMonth: asNum(m.birth_month),
    birthDay: asNum(m.birth_day),
  };
}

export const getOwnProfile = (actor: TeamActor, placesOf: PlacesOfMembers): Promise<OwnProfile | null> =>
  orFallback(ownProfileOf(actor.teamMemberId, placesOf), "[team/data] own profile", null);

async function ownProfileOf(teamMemberId: string, placesOf: PlacesOfMembers): Promise<OwnProfile | null> {
  const r = (await teamMemberOwnProfiles([teamMemberId])).get(teamMemberId);
  if (!r) return null;
  const [placeOf, mgr] = await Promise.all([placesOf([r]), getManagerPerson(r.manager_id)]);
  const person = r.people as PersonLite | null;
  return {
    id: r.id,
    employee_number: r.employee_number,
    employment_type: r.employment_type,
    work_location: r.work_location,
    status: r.status,
    start_date: r.start_date,
    employmentStage: r.employment_stage,
    probationEndsOn: r.probation_ends_on,
    person,
    avatarUrl: person?.avatar_url ?? null,
    ...placeOf(r),
    managerName: personName(mgr, null),
    extras: extrasOf(person?.metadata ?? null),
  };
}

// The own-service writes (an employee's own leave, equipment request and spark,
// and a scoped edit of a spark or an onboarding task) are commands on each
// owner's door since A.88.6, each applying the rule teamInsertOwn and
// teamUpdateInScope applied here: an insert is always for the actor's own id,
// and an edit re-reads the row's owner against the actor's scope first
// (time-off fileOwnLeave, org fileOwnEquipmentRequest, ideas postSpark and
// editIdeaInScope, onboarding editOnboardingTaskInScope).

// The actor's leave policy approval mode, read via team_members.leave_policy_id
// (the FK, so the decision follows the policy we assign). Self-scoped by
// actor.teamMemberId.
// No policy on file means manual approval: auto-approve is opt-in per policy.
export type OwnApprovalPolicy = { policyName: string | null; autoApprove: boolean };

/** What time-off answers about the policy a member is on (memberRequestRules). */
type PolicyOf = (teamMemberId: string) => Promise<{ name: string | null; auto_approve: boolean } | null>;

export async function getOwnApprovalPolicy(actor: TeamActor, policyOf: PolicyOf): Promise<OwnApprovalPolicy> {
  // A failed read means manual approval too: nobody's leave is approved by it.
  const policy = await orFallback(policyOf(actor.teamMemberId), "[team/data] own leave policy", null);
  return { policyName: policy?.name ?? null, autoApprove: policy?.auto_approve === true };
}

// The company directory: current team members (active, on leave, or on notice —
// people who work here today; pre_start and departed are excluded), with a FIXED
// safe column list. Company-visible by design, so it takes no per-actor filter —
// but it deliberately does NOT read the team_directory view, which carries every
// member's leave balance, and it exposes no contact details (deferred decision:
// names/roles only). Widening these columns is a reviewed change, not a tweak.

export type DirectoryEntry = {
  id: string;
  name: string;
  avatarUrl: string | null;
  positionTitle: string | null;
  departmentName: string | null;
  location: string | null;
  managerName: string | null;
};

export const getDirectory = (placesOf: PlacesOfMembers): Promise<DirectoryEntry[]> => orFallback(directoryEntries(placesOf), "[team/data] directory", []);

async function directoryEntries(placesOf: PlacesOfMembers): Promise<DirectoryEntry[]> {
  const members = await listTeamDirectory({ statuses: CURRENT_TEAM_STATUSES, employment: "any" });
  const placeOf = await placesOf(members);
  const rows = members.map((r) => {
    const legal = r.people ? legalName(r.people) : UNNAMED;
    return {
      id: r.id,
      managerId: r.manager_id,
      // The directory shows the name on record (S.14: legalName, not personName),
      // and keeps the team screens' own "—" for a member with no name at all.
      name: legal === UNNAMED ? "—" : legal,
      avatarUrl: r.people?.avatar_url ?? null,
      ...placeOf(r),
      location: r.work_location,
    };
  });
  // Managers are directory rows themselves — resolve names in-memory instead of
  // via the ambiguous self-referencing embed (see getManagerPerson).
  const nameById = new Map(rows.map((r) => [r.id, r.name]));
  const entries = rows.map(({ managerId, ...r }) => ({
    ...r,
    managerName: (managerId && nameById.get(managerId)) || null,
  }));
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

// The org chart: same audience and safe column list as the directory (names,
// roles, departments, city, photo — no contact details), plus manager_id and
// employment_type so the page can assemble the reporting tree and label
// contractors. A failed read raises: an empty list would draw "0 people" over
// a blank chart, which is a wrong answer; the page shows its error state.
export async function getOrgChart(placesOf: PlacesOfMembers): Promise<OrgEntry[]> {
  const rows = await listOrgChartWithEmail({ statuses: CURRENT_TEAM_STATUSES, employment: "any" });
  const placeOf = await placesOf(rows);
  const entries = rows.map((r) => ({
    id: r.id,
    personId: r.person_id,
    name: personName(r.people, "—"),
    legalName: r.people ? legalName(r.people, null) : null,
    avatarUrl: r.people?.avatar_url ?? null,
    ...placeOf(r),
    location: r.work_location,
    employmentType: r.employment_type,
    managerId: r.manager_id,
  }));
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

// Open headcount, keyed by the hiring manager who owns it. job_requisitions
// stores hiring_manager_id against people, not team_members, so callers that
// work in team_member ids (the org chart) match on OrgEntry.personId. Company
// visible like the rest of /team: title, location, and the public posting link
// only — never salary bands or candidate data.
// A failed read raises, like getOrgChart; a caller that can live without the
// roles says so at its own call site.
export async function getOpenRoles(): Promise<OpenRole[]> {
  const rows = mustRows(await openRequisitions(), "[team/data] job_requisitions");
  const roles = rows.map((r) => ({
    id: r.id,
    title: r.title ?? "Open role",
    slug: r.slug ?? null,
    location: r.location ?? null,
    employmentType: r.employment_type ?? null,
    isPublic: Boolean(r.is_public),
    hiringManagerPersonId: r.hiring_manager_id ?? null,
  }));
  return roles.sort((a, b) => a.title.localeCompare(b.title));
}

// Both org chart pages load through here and share one error state: null means
// a read failed (already logged); an empty company is an empty list, not null.
export async function loadOrgChart(placesOf: PlacesOfMembers): Promise<{ entries: OrgEntry[]; openRoles: OpenRole[] } | null> {
  try {
    const [entries, openRoles] = await Promise.all([getOrgChart(placesOf), getOpenRoles()]);
    return { entries, openRoles };
  } catch (e) {
    console.error("[team/data] org chart unavailable", e);
    return null;
  }
}

// Ideas that Spark Solutions: ideas and learnings are company-visible by
// design (the Learn and Share value — the whole team sees the feed), so like
// getDirectory these take no per-actor filter. The safety boundary is the
// FIXED column list (nothing beyond what the submitter typed plus their name)
// and the archived exclusion — archiving in the admin backlog is how a post
// is taken off the team feed. Widening the columns is a reviewed change.
export type SharedIdea = {
  id: string;
  kind: string;
  person_id: string;
  title: string;
  problem: string | null;
  data_needed: string | null;
  workflow: string | null;
  roi: string | null;
  story: string | null;
  takeaway: string | null;
  source_urls: string[] | null;
  office: string | null;
  ai_plan: string | null;
  ai_error: string | null;
  status: string;
  created_at: string;
  submitterName: string;
};

// One template literal from end to end: check-table-ownership reads a SELECT
// constant only when it opens and closes with the same quote.
function toSharedIdea(r: Record<string, unknown>): SharedIdea {
  const person = one(r.people as ManagerName | ManagerName[] | null);
  const { people: _people, ...rest } = r;
  return { ...(rest as Omit<SharedIdea, "submitterName">), submitterName: personName(person, "—") };
}

// A failed read raises to the error page (TH.4.4); as [] it drew "No sparks yet" over 49.
export async function getSharedIdeas(): Promise<SharedIdea[]> {
  const rows = mustRows(
    await sharedSparks(),
    "[team/data] ideas",
  );
  return (rows as unknown as Record<string, unknown>[]).map(toSharedIdea);
}

// Single idea for the detail page. Archived rows stay visible to their own
// submitter (their history) but disappear for everyone else.
export async function getSharedIdea(actor: TeamActor, id: string): Promise<SharedIdea | null> {
  const { data, error: dataError } = await sharedSpark(id);
  if (dataError) console.error("[team/data] ideas", dataError);
  if (!data) return null;
  const idea = toSharedIdea(data as unknown as Record<string, unknown>);
  if (idea.status === "archived" && idea.person_id !== actor.personId) return null;
  return idea;
}

// A colleague's company-visible profile: the directory-safe fields plus the
// get-to-know-you extras people self-edit (hometown, education, hobbies).
// Deliberately NO contact details and nothing from people_sensitive — the same
// boundary as the directory; widening it is a reviewed change, not a tweak.
export type MemberProfile = {
  id: string;
  personId: string; // people.id, which the dressed profile (LD.6) asks the ladders about
  name: string;
  fullName: string | null;
  avatarUrl: string | null;
  positionTitle: string | null;
  departmentName: string | null;
  workLocation: string | null;
  employmentType: string | null;
  startDate: string | null;
  managerId: string | null;
  managerName: string | null;
  hometown: string | null;
  education: string | null;
  hobbies: string[];
};

export const getMemberProfile = (teamMemberId: string, placesOf: PlacesOfMembers): Promise<MemberProfile | null> =>
  orFallback(memberProfileOf(teamMemberId, placesOf), "[team/data] member profile", null);

async function memberProfileOf(teamMemberId: string, placesOf: PlacesOfMembers): Promise<MemberProfile | null> {
  const [r] = await listOrgChartWithEmail({ statuses: CURRENT_TEAM_STATUSES, employment: "any", ids: [teamMemberId] });
  if (!r) return null;
  const [placeOf, started, metadata, mgr] = await Promise.all([
    placesOf([r]),
    teamMemberStartDates([r.id]),
    peopleMetadata([r.person_id]),
    getManagerPerson(r.manager_id),
  ]);
  const extras = extrasOf((metadata.get(r.person_id)?.metadata ?? null) as Record<string, unknown> | null);
  return {
    id: r.id,
    personId: r.person_id,
    name: personName(r.people, "—"),
    // The name on record under the member's shown name (S.16), like /team/profile.
    fullName: legalName(r.people, null),
    avatarUrl: r.people?.avatar_url ?? null,
    ...placeOf(r),
    workLocation: r.work_location,
    employmentType: r.employment_type,
    startDate: started.get(r.id)?.start_date ?? null,
    managerId: r.manager_id,
    managerName: personName(mgr, null),
    hometown: extras.hometown,
    education: extras.education,
    hobbies: extras.hobbies,
  };
}

// Self-scoped profile writes. Every function here is filtered on
// actor.personId (from the JWT-derived actor, never client input) and touches
// ONLY the fields an employee may edit about themselves. Employment fields,
// full_name (used for payroll), the company email and every name part stay
// admin-managed; widening these allowlists is a security decision, not a
// convenience. preferred_name left this list in S.23.6: HR owns the name a
// person goes by and sets it in the admin Team drawer, so a self-typed one
// can no longer reach the column, or display_name through its trigger.

// people columns the employee may self-edit.
const OWN_PEOPLE_COLUMNS = [
  "phone",
  "gender",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const;
type OwnPeopleColumn = (typeof OWN_PEOPLE_COLUMNS)[number];
// people.metadata keys the employee may self-edit (birth_month/day are derived
// from the full DOB, which itself lives in the restricted people_sensitive).
const OWN_METADATA_KEYS = [
  "personal_email",
  "hometown",
  "education",
  "hobbies",
  "birth_month",
  "birth_day",
] as const;
type OwnMetadataKey = (typeof OWN_METADATA_KEYS)[number];

// Merge-write the actor's own people columns + metadata. metadata is read then
// merged (the JS client can't do a jsonb `||`), so empty/null keys are removed
// rather than written as nulls, keeping the blob tidy.
export async function updateOwnBasics(
  actor: TeamActor,
  columns: Partial<Record<OwnPeopleColumn, string | null>>,
  metadata: Partial<Record<OwnMetadataKey, unknown>>,
): Promise<{ ok: boolean; error: string | null }> {
  const current = await orError(peopleMetadata([actor.personId]));
  // A failed read refuses the save. Starting from `{}` instead would write an
  // empty blob over the whole column and lose every key this form does not send.
  if (current.error) return { ok: false, error: current.error.message };
  const nextMeta: Record<string, unknown> = { ...(current.data.get(actor.personId)?.metadata as Record<string, unknown> | null | undefined) };
  for (const k of OWN_METADATA_KEYS) {
    if (!(k in metadata)) continue;
    const v = metadata[k];
    const empty = v == null || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) delete nextMeta[k];
    else nextMeta[k] = v;
  }
  const patch: Record<string, unknown> = { metadata: nextMeta, updated_at: new Date().toISOString() };
  for (const c of OWN_PEOPLE_COLUMNS) {
    if (c in columns) patch[c] = columns[c] ?? null;
  }
  const { error } = await updatePeople(patch).eq("id", actor.personId);
  return { ok: !error, error: error?.message ?? null };
}

// The actor's own restricted PII row (self-scoped). Returns null if none yet.
// A failed read raises rather than answering null: the profile page fills its
// editor from this row, so null on a failure drew twelve empty fields (bank
// account, tax code, national ID) and the next save wrote them all as null.
export async function getOwnSensitive(actor: TeamActor): Promise<SensitiveRow | null> {
  const { data, error: dataError } = await sensitiveRecordOf(actor.personId);
  if (dataError) throw new ReadFailure("[team/data] people_sensitive", dataError.message);
  return data ?? null;
}
