import { mustRows } from "@/kernel/data/read";
import { teamMemberDepartments } from "@/kernel/data/team-members";
import { listEmploymentDates } from "@/kernel/data/team-members-lists";
import { departmentsByIds } from "@/entities/org";

/** Someone who joined full time, with when they came and went; `department` is null when they have none. */
export type FullTimeMember = { status: string; start_date: string | null; end_date: string | null; department: string | null };

/** Everyone who ever joined full time: what the Team band of the Talent cockpit counts. A failed read raises. */
export async function fullTimeTeam(): Promise<FullTimeMember[]> {
  const members = await listEmploymentDates({ statuses: "any", employment: "full_time" });
  const departmentOf = await teamMemberDepartments(members.map((m) => m.id));
  const ids = [...new Set([...departmentOf.values()].map((m) => m.department_id).filter((id): id is string => id !== null))];
  const names = new Map(mustRows(await departmentsByIds(ids), "[talent cockpit] departments").map((d) => [d.id, d.name]));
  return members.map((m) => ({
    status: m.status,
    start_date: m.start_date,
    end_date: m.end_date,
    department: names.get(departmentOf.get(m.id)?.department_id ?? "") ?? null,
  }));
}
