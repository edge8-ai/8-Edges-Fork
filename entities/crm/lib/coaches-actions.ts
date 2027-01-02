"use server";

import { companyOs } from "@/kernel/data/supabase";
import { peopleOnFile } from "@/kernel/data/people";
import { mustRows } from "@/kernel/data/read";
import { ilikeLiteral } from "@/kernel/data/postgrest-filter";
import { requirePermission } from "@/kernel/identity/access-request";
import { peopleByEmail } from "@/kernel/identity/person-by-email";
import { findOrCreateCompanyByHost, insertCompanies, insertPeople } from "@/kernel/identity/writes";
import { recordAudit } from "@/kernel/audit/audit";
import { revalidateSurfaces } from "@/kernel/shell/surface";
import { linkPersonToCompanyOnce, personCompanyLinkIds } from "@/entities/contacts";
import { AddCoachInput, MoveCoachInput, UpdateCoachInput, firstCoachIssue, type AddCoachFields, type MoveCoachFields, type UpdateCoachFields } from "./coaches-shapes";

// The Coach Pipeline's writes: put a practice on the list, keep what we know
// about it, move it along. Each is guarded by the pipeline permission the
// CRM's Revenue pages use, and every row it writes leaves an audit row. The
// practice and its lead coach are the spine rows, found first and created only
// when nothing matches, so a profile never carries a name of its own.

type Result = { ok: true } | { ok: false; error: string };
type AddResult = { ok: true; message: string } | { ok: false; error: string };

function refresh() {
  revalidateSurfaces("/revenue/coaches");
  revalidateSurfaces("/revenue");
}

/** "https://www.example.com/about" to "example.com"; null when it is not a host. */
function hostOf(website: string | null): string | null {
  if (!website) return null;
  const host = website
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

// The practice by its website host when one is given, else by a unique exact
// name, else a new company. A website decides it because two practices can
// share a name and never a domain.
async function practiceFor(name: string, website: string | null, actor: string): Promise<{ id: string; created: boolean }> {
  const host = hostOf(website);
  if (host) {
    const { data, error } = await findOrCreateCompanyByHost(host, name, true);
    if (error) throw new Error(`Could not find or add the practice: ${error.message}`);
    const hit = (data ?? [])[0] as { company_id: string; created: boolean } | undefined;
    if (!hit) throw new Error(`Could not find or add a company for ${host}.`);
    if (hit.created) await recordAudit({ table: "companies", recordId: hit.company_id, operation: "insert", actor, newData: { name, website_url: host, created_by: "coach-pipeline" } });
    return { id: hit.company_id, created: hit.created };
  }
  const named = mustRows(await ilikeLiteral(companyOs.from("companies").select("id").is("archived_at", null), "name", name).limit(2), "[crm/coaches] companies by name");
  if (named.length === 1) return { id: named[0].id, created: false };
  const { data, error } = await insertCompanies({ name }).select("id").single();
  if (error) throw new Error(`Could not add the practice: ${error.message}`);
  await recordAudit({ table: "companies", recordId: data.id, operation: "insert", actor, newData: { name } });
  return { id: data.id, created: true };
}

// The lead coach by email (people.email is unique), else a new contact, linked
// to the practice once. An archived person is refused rather than revived.
async function leadCoachFor(name: string, email: string, companyId: string, actor: string): Promise<string> {
  const found = mustRows(await peopleByEmail(email, { archived: "include" }), "[crm/coaches] people by email");
  let personId: string | undefined = found[0]?.id;
  if (personId && (await peopleOnFile([personId])).get(personId)?.archived_at) throw new Error("That email belongs to an archived person. Restore them in Contacts first.");
  if (!personId) {
    const { data, error } = await insertPeople({ full_name: name, email, source: "coach_pipeline" }).select("id").single();
    if (error) throw new Error(`Could not add the coach: ${error.message}`);
    personId = data.id;
    await recordAudit({ table: "people", recordId: personId, operation: "insert", actor, newData: { full_name: name, email, source: "coach_pipeline" } });
  }
  const linked = mustRows(await personCompanyLinkIds(personId, companyId), "[crm/coaches] person_companies");
  if (!linked.length) {
    const { error } = await linkPersonToCompanyOnce(personId, companyId, true);
    if (error) throw new Error(`Could not link the coach to the practice: ${error.message}`);
    await recordAudit({ table: "person_companies", recordId: `${personId}:${companyId}`, operation: "insert", actor, newData: { person_id: personId, company_id: companyId, via: "coach-pipeline" } });
  }
  return personId;
}

export async function addCoach(fields: AddCoachFields): Promise<AddResult> {
  const { user, personId } = await requirePermission("crm.pipeline");
  const parsed = AddCoachInput.safeParse(fields);
  if (!parsed.success) return { ok: false, error: firstCoachIssue(parsed.error) };
  const v = parsed.data;

  let message: string;
  try {
    const practice = await practiceFor(v.practiceName, v.website, user.email);
    const existing = mustRows(await companyOs.from("coach_profiles").select("id, archived_at").eq("company_id", practice.id).limit(1), "[crm/coaches] existing profile");
    if (existing[0]) return { ok: false, error: existing[0].archived_at ? "That practice has an archived coach profile." : "That practice is already in the coach pipeline." };
    const leadId = v.coachName && v.coachEmail ? await leadCoachFor(v.coachName, v.coachEmail, practice.id, user.email) : null;

    const row = {
      company_id: practice.id,
      primary_person_id: leadId,
      stage: v.stage,
      source: v.source,
      framework: v.framework,
      network: v.network,
      area_served: v.areaServed,
      coach_count: v.coachCount,
      owner_id: personId,
    };
    const { data, error } = await companyOs.from("coach_profiles").insert(row).select("id").single();
    if (error) return { ok: false, error: error.message };
    await recordAudit({ table: "coach_profiles", recordId: data.id, operation: "insert", actor: user.email, newData: row });
    message = `Added: ${practice.created ? "a new company" : "an existing company"}${leadId ? ", with its lead coach" : ""}.`;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  refresh();
  return { ok: true, message };
}

export async function updateCoach(fields: UpdateCoachFields): Promise<Result> {
  const { user } = await requirePermission("crm.pipeline");
  const parsed = UpdateCoachInput.safeParse(fields);
  if (!parsed.success) return { ok: false, error: firstCoachIssue(parsed.error) };
  const v = parsed.data;

  const patch = {
    source: v.source,
    framework: v.framework,
    network: v.network,
    area_served: v.areaServed,
    coach_count: v.coachCount,
    active_clients: v.activeClients,
    client_profile: v.clientProfile,
    engagement_model: v.engagementModel,
    tools: v.tools,
    ai_stance: v.aiStance,
    audience: v.audience,
    terms: v.terms,
    system_built: v.systemBuilt,
    ai_officer_certified: v.aiOfficerCertified,
    next_step: v.nextStep,
    next_step_date: v.nextStepDate,
    notes: v.notes,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await companyOs.from("coach_profiles").update(patch).eq("id", v.id).is("archived_at", null).select("id");
  if (error) return { ok: false, error: error.message };
  if (!data.length) return { ok: false, error: "That coach is gone or archived." };
  await recordAudit({ table: "coach_profiles", recordId: v.id, operation: "update", actor: user.email, newData: patch });
  refresh();
  return { ok: true };
}

export async function moveCoach(fields: MoveCoachFields): Promise<Result> {
  const { user } = await requirePermission("crm.pipeline");
  const parsed = MoveCoachInput.safeParse(fields);
  if (!parsed.success) return { ok: false, error: firstCoachIssue(parsed.error) };
  const v = parsed.data;

  const now = new Date().toISOString();
  const patch = { stage: v.stage, stage_changed_at: now, lost_reason: v.stage === "lost" ? v.lostReason : null, updated_at: now };
  const { data, error } = await companyOs.from("coach_profiles").update(patch).eq("id", v.id).is("archived_at", null).neq("stage", v.stage).select("id");
  if (error) return { ok: false, error: error.message };
  if (!data.length) return { ok: false, error: "That coach is already at that stage, or is gone." };
  await recordAudit({ table: "coach_profiles", recordId: v.id, operation: "update", actor: user.email, newData: patch });
  refresh();
  return { ok: true };
}
