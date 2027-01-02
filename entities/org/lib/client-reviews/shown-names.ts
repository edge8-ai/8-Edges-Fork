import { type NamedPerson, personName } from "@/kernel/config/people-name";

/** What the client-review pages call each of these team members, by member id. */
export function shownNames(members: ReadonlyMap<string, { id: string; people: NamedPerson | null }>): Map<string, string> {
  return new Map([...members.values()].map((m) => [m.id, personName(m.people, "Team member")]));
}
