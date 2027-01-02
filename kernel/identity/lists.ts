import { companyOsUntyped } from "@/kernel/data/supabase";
import { countRows, pageList, type ListParams, type ListResult } from "@/kernel/data/paged-list";
import type { Employment } from "@/kernel/data/team-members-lists";
import type { Statuses } from "@/kernel/data/team-members";

// The admin shelves' paged lists and badge counts over the kernel's identity tables (ADR 0025,
// ADR 0029). The kernel's pager names no table: each question here hands it
// this owner's `.from()`, so check:table-ownership resolves every read and the
// owner answers for it. They replace company-os's listEntity/countEntity, which
// took the table as a bare string. A companies list still takes its columns and
// filters from the caller. The team list takes neither (I2.335): it answers the
// ids of one page, and the records come from a named read.

export function companiesPage<T>(select: string, params: ListParams = {}): Promise<ListResult<T>> {
  return pageList<T>(() => companyOsUntyped.from("companies"), select, params);
}

/** Which members a tab covers, in the words of kernel/data/team-members-lists.ts. */
export type TeamSegment = { statuses: Statuses; employment: Extract<Employment, "any" | "contractors"> };

function filtersOf({ statuses, employment }: TeamSegment): NonNullable<ListParams["filters"]> {
  return {
    ...(statuses === "any" ? {} : { status: [...statuses] }),
    ...(employment === "contractors" ? { employment_type: "contract" } : {}),
  };
}

// A name and a title are not columns of team_members: they are ordered by
// through the rows joined for it, in the form PostgREST reads.
const TEAM_ORDER = {
  name: "people(display_name)",
  title: "positions(title)",
  employee_number: "employee_number",
  employment_type: "employment_type",
  work_location: "work_location",
  career_level: "career_level",
  status: "status",
  start_date: "start_date",
  created_at: "created_at",
} as const;
export type TeamOrder = keyof typeof TEAM_ORDER;
export const isTeamOrder = (key: string | undefined): key is TeamOrder => key !== undefined && Object.hasOwn(TEAM_ORDER, key);

/**
 * One page of the team's member ids, searched by name and in the order asked
 * for. Take the ids to kernel/data/team-members.ts for what is shown of each.
 */
export async function teamMemberIdsPage(
  { sort, search, page, pageSize, dir, ...segment }: TeamSegment & Pick<ListParams, "search" | "page" | "pageSize" | "dir"> & { sort: TeamOrder },
): Promise<ListResult<string>> {
  // PostgREST only narrows the members by a joined column when the join is an
  // inner one, so a search asks for `!inner`. Without a search it stays a left
  // join, and a member with no linked person is still listed.
  const select = `id, people!person_id${search ? "!inner" : ""}(display_name), positions!position_id(title)`;
  const list = await pageList<{ id: string }>(() => companyOsUntyped.from("team_members"), select, {
    page,
    pageSize,
    search,
    searchEmbed: { table: "people", columns: ["display_name", "full_name", "preferred_name"] },
    sort: TEAM_ORDER[sort],
    dir,
    filters: filtersOf(segment),
  });
  return { ...list, rows: list.rows.map((row) => row.id) };
}

export function countTeamMembers(segment: TeamSegment): Promise<number> {
  return countRows(() => companyOsUntyped.from("team_members"), "team_members", filtersOf(segment));
}
