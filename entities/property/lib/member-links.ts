// The people of the agency's system, pointed at the people they are here (property_members.person_id).
//
// - It never makes a person. A member whose email no team member holds stays unlinked.
// - It links to team members only. A contact who happens to share a member's email is not that member.
// - It never replaces a link, and never links when the answer is not one member to one person: two
//   members on one email (a shared mailbox could be anyone's), two people on one email, or a person
//   another member holds.
//
// Its report is the run's own: a member that could not be linked never fails the sync, since a
// failed run reads as "failed" to everyone looking at the lists.

export type WithEmail = { id: string; email: string | null };
export type MemberIO = {
  /** The present members that point at no person yet. */
  unlinked(): Promise<WithEmail[]>;
  /** Current team members. */
  team(): Promise<WithEmail[]>;
  /** The people some member already points at. */
  linkedPeople(): Promise<ReadonlySet<string>>;
  /** Points the member at the person unless it was linked meanwhile; whether this call linked it. */
  link(memberId: string, personId: string): Promise<boolean>;
};

export type MemberLinkReport = {
  /** Members with exactly one person, who would be linked (or were, on a real run). */
  matched: number;
  linked: number;
  /** No team member holds the member's email, or it has none. */
  unmatched: number;
  /** Left alone because the answer was not one member to one person. */
  ambiguous: number;
  failures: string[];
};

const normal = (email: string | null) => {
  const e = email?.trim().toLowerCase();
  return e && e.includes("@") ? e : null;
};
const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

function matchMembers(members: WithEmail[], team: WithEmail[], taken: ReadonlySet<string>) {
  const peopleByEmail = new Map<string, string[]>();
  for (const p of team) {
    const e = normal(p.email);
    if (e) peopleByEmail.set(e, [...(peopleByEmail.get(e) ?? []), p.id]);
  }
  const memberUses = new Map<string, number>();
  for (const m of members) {
    const e = normal(m.email);
    if (e) memberUses.set(e, (memberUses.get(e) ?? 0) + 1);
  }
  const claimed = new Set(taken);
  const links: { memberId: string; personId: string }[] = [];
  let unmatched = 0;
  let ambiguous = 0;
  for (const m of members) {
    const e = normal(m.email);
    const people = e ? peopleByEmail.get(e) : undefined;
    if (!e || !people) {
      unmatched += 1;
    } else if (people.length > 1 || (memberUses.get(e) ?? 0) > 1 || claimed.has(people[0])) {
      ambiguous += 1;
    } else {
      claimed.add(people[0]);
      links.push({ memberId: m.id, personId: people[0] });
    }
  }
  return { links, unmatched, ambiguous };
}

export async function linkMembers(opts: { deadline: number; dryRun: boolean }, io: MemberIO): Promise<MemberLinkReport> {
  const report: MemberLinkReport = { matched: 0, linked: 0, unmatched: 0, ambiguous: 0, failures: [] };
  try {
    const [members, team, taken] = await Promise.all([io.unlinked(), io.team(), io.linkedPeople()]);
    const { links, unmatched, ambiguous } = matchMembers(members, team, taken);
    report.matched = links.length;
    report.unmatched = unmatched;
    report.ambiguous = ambiguous;
    if (opts.dryRun) return report;
    for (const { memberId, personId } of links) {
      if (Date.now() >= opts.deadline) break;
      try {
        if (await io.link(memberId, personId)) report.linked += 1;
      } catch (err) {
        report.failures.push(`${memberId}: ${why(err)}`);
      }
    }
  } catch (err) {
    report.failures.push(`members: ${why(err)}`);
  }
  return report;
}
