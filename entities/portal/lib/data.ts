// The ONLY sanctioned path for /portal code to read company_os. Every /portal
// page and server action must go through here rather than importing the
// service-role `companyOs` client directly — the same ban that entities/team/lib/data.ts
// enforces for /team. Portal users are external client contacts, so an unscoped
// query would leak other clients' data (or Edge8-internal data); funnelling
// reads through one helper that injects the actor's scope filter makes that
// structurally impossible. Unlike /team, there is NO "company-visible" tier
// here: every read this file returns is limited to the visitor's companies, to
// those they administer, or to themselves. scripts/check-portal-reads.mjs
// names the portal files that still hold the client themselves.

import { companyOs, companyOsUntyped, type CompanyOsInsert } from "@/kernel/data/supabase";
import type { PortalActor } from "@/kernel/identity/portal-auth";
import { programInCompanies } from "@/entities/client-programs";
import { adminCompanyScope } from "@/entities/portal/lib/roles";

// Tables /portal may read, and the column + scope each is filtered on. A table
// not listed here cannot be read through this file. Expand this deliberately,
// always with an explicit scope key and a test in portal-scope.test.ts or, for
// programs, programs-scope.test.ts.
// `company` filters by actor.companyScope; `admin_company` by only those of the actor's companies
// where they hold the portal admin role; `person` by the actor's own person id.
//
// An entry is usually named after its table. A table that answers two questions
// has a second entry under its own name, with `table` saying where it reads, so
// neither question can be asked with the other's scope.
//
// A table with no scope column of its own is limited `through` the row that has
// one: portalRead adds that join to every select, and `column` is the column on
// the far side. The join must be `!inner`, because PostgREST answers a filter on
// any other join by emptying the join and keeping the row. It is named `scope`,
// so a caller that joins the same table itself does not collide with it.
type ScopeKind = "company" | "admin_company" | "person";
const SCOPE_ALLOWLIST: Record<string, { table?: string; column: string; scope: ScopeKind; through?: string }> = {
  people: { column: "id", scope: "person" },
  portal_members: { column: "person_id", scope: "person" },
  company_portal_members: { table: "portal_members", column: "company_id", scope: "admin_company" },
  staff_assignments: { column: "company_id", scope: "company" },
  program_plans: {
    column: "scope.company_id",
    scope: "company",
    through: "scope:ai_programs!program_plans_ai_program_id_fkey!inner(company_id)",
  },
  event_registrations: { column: "person_id", scope: "person" },
  client_backlog_items: { column: "company_id", scope: "company" },
  client_roadmap_groups: { column: "company_id", scope: "company" },
  client_roadmap_overview: { column: "company_id", scope: "company" },
};

function scopeIds(actor: PortalActor, scope: ScopeKind): string[] {
  if (scope === "company") return actor.companyScope;
  return scope === "admin_company" ? adminCompanyScope(actor) : [actor.personId];
}

// Scoped read: returns a query builder already filtered to the actor's scope.
// Chain further .eq/.order/.limit as needed; the scope filter cannot be removed.
// Callers select explicit column lists, never `*` — what a client may see is
// decided per column, not per table (see the design doc's privacy rules).
export function portalRead(
  actor: PortalActor,
  table: keyof typeof SCOPE_ALLOWLIST,
  select: string,
) {
  const cfg = SCOPE_ALLOWLIST[table];
  if (!cfg) throw new Error(`portalRead: '${table}' is not in the /portal scope allowlist`);
  const ids = scopeIds(actor, cfg.scope);
  return companyOsUntyped.from(cfg.table ?? table).select(cfg.through ? `${select}, ${cfg.through}` : select).in(cfg.column, ids);
}

// The one write this file makes. program_plans is the portal's own table, so no
// other entity has a door for it, and a plan is only ever added to a program of
// one of the visitor's companies, whatever program id it is handed. The caller
// still checks that the visitor's role may contribute.
export async function insertProgramPlan(actor: PortalActor, plan: CompanyOsInsert<"program_plans">) {
  const owned = await programInCompanies(plan.ai_program_id, actor.companyScope);
  if (!owned.ok) return { data: null, error: { message: owned.error } };
  if (!owned.program) return { data: null, error: { message: "the program is not one of the visitor's" } };
  return companyOs.from("program_plans").insert(plan).select("id").single();
}

// Ownership assertion for id-taking mutations: confirms a target row belongs to
// the actor's scope BEFORE the caller mutates it. Closes IDOR — an action must
// never trust a client-supplied id as the authorization subject. Returns the
// row's scope id when in scope, or null when the row is missing or out of scope.
export async function assertInScope(
  actor: PortalActor,
  table: keyof typeof SCOPE_ALLOWLIST,
  id: string,
): Promise<string | null> {
  const cfg = SCOPE_ALLOWLIST[table];
  if (!cfg) throw new Error(`assertInScope: '${table}' is not in the /portal scope allowlist`);
  const { data, error: scopeErr } = await companyOsUntyped.from(cfg.table ?? table).select(cfg.through ?? cfg.column).eq("id", id).maybeSingle();
  if (scopeErr) console.error("[portal/data] assertInScope", table, scopeErr);
  if (!data) return null;
  // "scope.company_id" is the company_id inside the joined row named scope.
  const owner = cfg.column.split(".").reduce<unknown>((row, key) => (row as Record<string, unknown> | null)?.[key], data);
  return typeof owner === "string" && scopeIds(actor, cfg.scope).includes(owner) ? owner : null;
}
