import { listReportingLines } from "@/kernel/data/team-members-lists";
import { refuseReportingLine } from "./org-tree";

// The one check every reporting-line write passes through: the org chart's
// edit mode and the Talent record's manager field. It reads the whole graph
// (a few dozen rows), because a loop can only be seen from the top of it. A
// failed read raises rather than saying "no loop", since the permissive answer
// is the wrong one here.
export async function reportingLineRefusal(memberId: string, managerId: string | null): Promise<string | null> {
  if (!managerId) return null;
  const rows = await listReportingLines({ statuses: "any", employment: "any" });
  return refuseReportingLine(
    rows.map((r) => ({ id: r.id, managerId: r.manager_id, status: r.status })),
    memberId,
    managerId,
  );
}
