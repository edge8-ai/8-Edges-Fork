import { mustPages } from "@/kernel/data/read";
import { STALE_ARREARS_DAYS, STALE_TENANCY_DAYS, type StaleArrears, type StaleTenancy } from "../lib/stale";
import { propertyDb } from "./db";
import { namesOf } from "./must";

// The reads behind the records to check (lib/stale.ts): one manager's own, or everyone's for
// someone who covers for the managers. The two thresholds are asked of the database, so a page
// never reads the portfolio to find a handful.

type TenancyRow = { source_id: string; unit_id: string | null; address_text: string | null; item_date: string; days_late: number; owner_id: string | null };
type ArrearsRow = { record_id: string; unit_id: string | null; address_text: string | null; tenant_name: string | null; amount: number | string | null; days_behind: number; owner_member_id: string | null };

/** `everyone`: someone who covers sees every manager's, each with the manager's name. */
export async function readStale(memberId: string, everyone: boolean): Promise<{ tenancies: StaleTenancy[]; arrears: StaleArrears[] }> {
  const [tenancies, arrears] = await Promise.all([
    mustPages<TenancyRow>("[property] tenancies long past their move-out", (from, to) => {
      const q = propertyDb
        .from("property_owner_items")
        .select("source_id, unit_id, address_text, item_date, days_late, owner_id")
        .eq("kind", "vacate")
        .gte("days_late", STALE_TENANCY_DAYS);
      return (everyone ? q : q.eq("owner_id", memberId)).order("item_id").range(from, to);
    }),
    mustPages<ArrearsRow>("[property] tenants far behind with no task", (from, to) => {
      const q = propertyDb
        .from("property_must_do")
        .select("record_id, unit_id, address_text, tenant_name, amount, days_behind, owner_member_id")
        .eq("rule_key", "arrears")
        .is("task_id", null)
        .gte("days_behind", STALE_ARREARS_DAYS);
      return (everyone ? q : q.eq("owner_member_id", memberId)).order("must_id").range(from, to);
    }),
  ]);
  const others = [...tenancies.map((t) => t.owner_id), ...arrears.map((a) => a.owner_member_id)].filter((id): id is string => id !== null && id !== memberId);
  const names = await namesOf(others);
  const managerOf = (id: string | null) => (id === null ? "No manager" : id === memberId ? null : (names.get(id) ?? "Another manager"));
  return {
    tenancies: tenancies.map((t) => ({
      tenancyId: t.source_id,
      unitId: t.unit_id,
      address: t.address_text,
      movedOutOn: t.item_date,
      daysSince: t.days_late,
      ownerName: managerOf(t.owner_id),
    })),
    arrears: arrears.map((a) => ({
      tenancyId: a.record_id,
      unitId: a.unit_id,
      address: a.address_text,
      tenantName: a.tenant_name,
      amount: a.amount === null ? null : Number(a.amount),
      daysBehind: a.days_behind,
      ownerName: managerOf(a.owner_member_id),
    })),
  };
}
