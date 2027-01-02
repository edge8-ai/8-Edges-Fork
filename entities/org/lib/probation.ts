// Probation tracking: the employees on probation, how long they have left, and
// who reviews them. Powers the admin surface and the daily cron that nudges
// managers two weeks before probation ends.

import { orFallback, readOr } from "@/kernel/data/read";
import { teamMemberNamesWithEmail } from "@/kernel/data/team-members";
import { listProbationsWithEmail } from "@/kernel/data/team-members-lists";
import { personName } from "@/kernel/config/people-name";
import { departmentsByIds, positionsByIds } from "./directory";

export type ProbationRow = {
  teamMemberId: string;
  personId: string | null;
  name: string;
  position: string | null;
  department: string | null;
  startDate: string | null;
  endsOn: string | null;
  daysLeft: number | null;
  managerName: string | null;
  managerEmail: string | null;
};


function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.parse(fromISO + "T00:00:00Z");
  const b = Date.parse(toISO + "T00:00:00Z");
  return Math.round((b - a) / 86400000);
}

const idsIn = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => !!id))];

// `todayISO` (YYYY-MM-DD, Saigon date) is passed so the caller controls the
// reference day — the route computes it, keeping this function pure of clocks.
export async function getProbationRows(todayISO: string): Promise<ProbationRow[]> {
  const rows = await orFallback(
    listProbationsWithEmail({
      // Probations still to decide: at work, about to start or on leave; someone working out notice is leaving.
      statuses: ["active", "pre_start", "on_leave"],
      // Contractors have no probation to decide: the employee cycle does not
      // apply to them, the same rule the onboarding backfill keeps. One with a
      // probation stage on their record was listed as a decision due (18 Dec 2026).
      employment: "employees",
    }),
    "[company-os/probation] team_members",
    [],
  );
  // A probation is still listed when a name beside it cannot be read.
  const [managers, positions, departments] = await Promise.all([
    orFallback(teamMemberNamesWithEmail(rows.map((r) => r.manager_id)), "[company-os/probation] managers", new Map()),
    positionsByIds(idsIn(rows.map((r) => r.position_id))),
    departmentsByIds(idsIn(rows.map((r) => r.department_id))),
  ]);
  const titleById = new Map(readOr(positions, "[company-os/probation] positions", []).map((p) => [p.id, p.title] as const));
  const departmentById = new Map(readOr(departments, "[company-os/probation] departments", []).map((d) => [d.id, d.name] as const));

  return rows
    .map((r): ProbationRow => {
      const mgr = r.manager_id ? managers.get(r.manager_id)?.people : null;
      const endsOn = r.probation_ends_on;
      return {
        teamMemberId: r.id,
        personId: r.person_id,
        name: personName(r.people, "—"),
        position: r.position_id ? titleById.get(r.position_id) ?? null : null,
        department: r.department_id ? departmentById.get(r.department_id) ?? null : null,
        startDate: r.start_date,
        endsOn,
        daysLeft: endsOn ? daysBetween(todayISO, endsOn) : null,
        managerName: personName(mgr, null),
        managerEmail: mgr?.email ?? null,
      };
    })
    .sort((a, b) => (a.endsOn ?? "9999").localeCompare(b.endsOn ?? "9999"));
}
