import { peopleNamesWithEmail } from "@/kernel/data/people";
import { orFallback } from "@/kernel/data/read";
import { personName } from "@/kernel/config/people-name";
import { listCurrentTeamPeople } from "@/kernel/identity/team-people";

// The one list of people who can be given work: owners, assignees, custody
// holders. Everything that renders a PersonSelect sources from here.
//
// Assignability is driven by team_members.status, never by people.persona.
// persona is the CRM lifecycle tag and drifts from employment reality in both
// directions: active staff still carrying job_seeker from before they were
// hired, and leavers keeping persona='employee' forever.
//
// Employees and contractors both appear, so employment_type is not filtered.
// Contractors are team_members with employment_type='contract'.

export type PersonOption = { id: string; name: string };

/** Everyone on the team now, each person once, archived people left out. Empty when the read fails, and logged. */
export async function listAssignablePeople(): Promise<PersonOption[]> {
  return orFallback(listCurrentTeamPeople(), "[company-os/crm] people who can be given work", []);
}

// Names for people who are no longer assignable but are still attached to a
// record: a metric owned by someone who left, an issue assigned before they
// went. Archived people are included here on purpose, the record still has to
// render a name.
export async function listPeopleNames(ids: string[]): Promise<Map<string, string>> {
  const people = await orFallback(peopleNamesWithEmail(ids), "[company-os/crm] people", new Map());
  return new Map([...people.values()].map((p) => [p.id, personName(p)]));
}
