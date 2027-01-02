import { orError } from "@/kernel/data/read";
import { listContractorsWithEmail } from "@/kernel/data/team-members-lists";
import { currentContractorRates } from "@/entities/finance";
import { placesOfMembers } from "@/entities/org";
import { personName } from "@/kernel/config/people-name";
import { num } from "@/entities/work-requests/lib/contractors";
import type { ContractorRow } from "./contractor-shared";

// Roster read: contract team members, what their jobs are called and their
// current rates, merged in JS — the roster is a handful of people, not a paged
// table.
//
// Rates are pay data (the finance-cleared admins only): the caller passes includeRates from
// the people.pay atom, and when false the compensation query never runs — rates
// stay null server-side rather than being fetched and hidden.

// Everybody ever engaged as a contractor, whatever their status, longest
// engaged first; someone with no start date goes last.
async function roster() {
  const contractors = await listContractorsWithEmail({ statuses: "any" });
  const placeOf = await placesOfMembers(contractors);
  return contractors
    .map((c) => ({ ...c, ...placeOf(c) }))
    .sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999"));
}

export async function listContractors(
  includeRates: boolean,
): Promise<{ rows: ContractorRow[]; error: string | null }> {
  const { data: contractors, error } = await orError(roster());
  if (error) return { rows: [], error: error.message };

  const ids = contractors.map((c) => c.id);
  const rateByTm = new Map<
    string,
    { hourly: number | null; overtime: number | null; billable: number | null; currency: string }
  >();
  if (includeRates && ids.length > 0) {
    const { data: comps, error: cErr } = await currentContractorRates(ids);
    if (cErr) return { rows: [], error: cErr.message };
    for (const c of comps ?? []) {
      const cur =
        rateByTm.get(c.team_member_id) ?? { hourly: null, overtime: null, billable: null, currency: "usd" };
      if (c.comp_type === "hourly") cur.hourly = num(c.amount_cents);
      if (c.comp_type === "overtime") cur.overtime = num(c.amount_cents);
      if (c.comp_type === "billable") cur.billable = num(c.amount_cents);
      // billable is always usd; the roster currency reflects the internal rates
      if (c.comp_type !== "billable") cur.currency = c.currency || "usd";
      rateByTm.set(c.team_member_id, cur);
    }
  }

  const rows: ContractorRow[] = contractors.map((tm) => {
    const rates = rateByTm.get(tm.id);
    return {
      id: tm.id,
      team_member_id: tm.id,
      person_id: tm.person_id,
      display_name: personName(tm.people),
      email: tm.people?.email ?? "",
      status: tm.status,
      start_date: tm.start_date,
      department: tm.departmentName,
      position: tm.positionTitle,
      hourly_rate_cents: rates?.hourly ?? null,
      overtime_rate_cents: rates?.overtime ?? null,
      billable_rate_cents: rates?.billable ?? null,
      currency: rates?.currency ?? "usd",
    };
  });
  return { rows, error: null };
}
