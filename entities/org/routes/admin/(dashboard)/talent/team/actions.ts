"use server";

import { revalidatePath } from "next/cache";
import { companyOs } from "@/kernel/data/supabase";
import { orError } from "@/kernel/data/read";
import {
  teamMemberDepartments,
  teamMemberEmails,
  teamMemberEmploymentTypes,
  teamMemberManagers,
  teamMemberNameParts,
  teamMemberNamesWithEmail,
  teamMemberPeople,
} from "@/kernel/data/team-members";
import { requirePermission } from "@/kernel/identity/access-request";
import { recordAudit } from "@/kernel/audit/audit";
import { sendTransactionalEmail } from "@/kernel/messaging/email";
import { setPersonAvatar, type AvatarResult } from "@/entities/retreats";
import { upsertPeopleSensitive, type SensitiveInput } from "@/entities/crm";
import { saveSalaryChange as recordSalaryChange } from "@/entities/org/lib/compensation";
import { reportingLineRefusal } from "@/entities/org/lib/reporting-lines";
import { openReviewCycle, reviewSurveySlug } from "@/entities/org/lib/reviews";
import { slugify } from "@/kernel/config/slug";
import { updatePeople, updateTeamMembers } from "@/kernel/identity/writes";
import { externalHref, LINKEDIN_NOT_A_LINK } from "@/kernel/ui/url";
import { personName } from "@/kernel/config/people-name";
import { namePartRefusal, shownNameAfter } from "@/entities/org/lib/name-parts";
import { isCareerLevel } from "@/entities/org/lib/career-levels";
import { parseTerminationNote } from "@/kernel/identity/termination-note";
import { isLeavingReason } from "@/kernel/identity/leaving-reason";

type Result = { ok: true; message: string } | { ok: false; error: string };

// Admin sets a team member's photo. Bound to a personId in the page, so the
// AvatarUpload component only sends the file. Gated by requireAdmin + audited.
export async function adminSetPersonAvatar(
  personId: string,
  formData: FormData,
): Promise<AvatarResult> {
  const { user: admin } = await requirePermission("org.people");
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "No file received." };
  const res = await setPersonAvatar(personId, file);
  if (res.ok) {
    await recordAudit({
      table: "people",
      recordId: personId,
      operation: "update",
      actor: admin.email,
      context: { field: "avatar_url", via: "admin" },
    });
    revalidatePath("/admin/talent/team");
  }
  return res;
}

// Admin sets the contract start date — the date the full-time labor contract
// begins, distinct from start_date (the probation/Day 1 anchor). The 45-day
// review's "extend probation 30 days" decision moves it automatically; this is
// the manual override.
// Plain <form action>, so it returns void; failures log server-side and the
// page re-renders with the stored value either way.
// Returned to the client form (useActionState) so the Save button can confirm
// success or surface a real error instead of silently swallowing it.
export type SaveResult = { ok: true } | { ok: false; error: string };

export async function saveContractStartDate(
  teamMemberId: string,
  _prev: SaveResult | null,
  formData: FormData,
): Promise<SaveResult> {
  const { user: admin } = await requirePermission("org.people");
  const raw = formData.get("contract_start_date");
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: "Enter a valid date." };
  const { error } = await updateTeamMembers({ contract_start_date: value || null })
    .eq("id", teamMemberId);
  if (error) {
    console.error("[talent] contract_start_date save failed:", error.message);
    return { ok: false, error: "Could not save. Please try again." };
  }
  await recordAudit({
    table: "team_members",
    recordId: teamMemberId,
    operation: "update",
    actor: admin.email,
    context: { field: "contract_start_date", value: value || null },
  });
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return { ok: true };
}

// Admin edits the restricted PII record. Gated by the page's atom AND
// people.identity (ADR 0014), which Super Admin holds by declaration; a plain
// admin cannot write it. The upsert records its own audit row with the admin's email.
export async function saveSensitiveDetails(
  personId: string,
  input: SensitiveInput,
): Promise<Result> {
  const access = await requirePermission("org.people");
  const admin = access.user;
  if (!access.may("people.identity")) {
    return { ok: false, error: "Not authorized." };
  }
  const res = await upsertPeopleSensitive(personId, input, admin.email);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath("/admin/talent/team");
  return { ok: true, message: "Saved." };
}

// Add a salary change (holders of people.pay only). Append-only: the lib supersedes the
// current salary row and inserts a new one. Audits the CHANGE (comp_type +
// effective date) but NEVER the amount, so salaries never leak via audit_log.
export async function saveSalaryChange(
  teamMemberId: string,
  input: { salaryVnd: number; salaryUsdCents: number; effectiveFrom: string; changeReason?: string | null },
): Promise<Result> {
  const access = await requirePermission("org.people");
  const admin = access.user;
  if (!access.may("people.pay")) {
    return { ok: false, error: "Not authorized." };
  }
  const salaryVnd = Math.round(Number(input.salaryVnd));
  const salaryUsdCents = Math.round(Number(input.salaryUsdCents));
  if (!Number.isFinite(salaryVnd) || salaryVnd < 0 || !Number.isFinite(salaryUsdCents) || salaryUsdCents < 0) {
    return { ok: false, error: "Enter a valid salary amount." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom)) {
    return { ok: false, error: "Enter a valid effective date." };
  }
  const res = await recordSalaryChange(teamMemberId, {
    salaryVnd,
    salaryUsdCents,
    effectiveFrom: input.effectiveFrom,
    changeReason: input.changeReason?.trim() || null,
  });
  if (!res.ok) return { ok: false, error: res.error };
  await recordAudit({
    table: "compensation_sensitive",
    recordId: res.id,
    operation: "insert",
    actor: admin.email,
    newData: { comp_type: "salary", effective_from: input.effectiveFrom },
    context: { via: "team_compensation" },
  });
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return { ok: true, message: "Salary change saved." };
}

// Open a review cycle now (the "Send Review Now" button on the profile). Any
// admin may trigger it — it carries no salary/PII. Creates the self + manager
// rows via openReviewCycle, then emails the employee and their manager a link
// to their side. Idempotent per cycle label, so a double click is harmless.
const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL ?? "";
const REVIEW_TYPE_NAMES: Record<string, string> = {
  probation: "Probation review",
  midyear: "Mid-year check-in",
  renewal: "Renewal review",
  adhoc: "Performance review",
};

export async function sendReviewNow(
  teamMemberId: string,
  reviewType: "probation" | "midyear" | "renewal" | "adhoc",
): Promise<Result> {
  const { user: admin } = await requirePermission("org.people");
  if (!["probation", "midyear", "renewal", "adhoc"].includes(reviewType))
    return { ok: false, error: "Unknown review type." };

  // Subject + manager-of-record, with the emails to notify.
  const subject = await orError(Promise.all([teamMemberManagers([teamMemberId]), teamMemberNamesWithEmail([teamMemberId])]));
  if (subject.error) return { ok: false, error: subject.error.message };
  const [managers, names] = subject.data;
  const subjectPerson = names.get(teamMemberId)?.people;
  const managerId = managers.get(teamMemberId)?.manager_id;
  if (!names.has(teamMemberId)) return { ok: false, error: "Team member not found." };
  // Named to the manager in the third person, so the name shown, not a greeting.
  const subjectName = personName(subjectPerson, "your report");
  if (!managerId)
    return { ok: false, error: "Set a manager for this person before starting a review." };

  const manager = await orError(teamMemberEmails([managerId]));
  if (manager.error) return { ok: false, error: manager.error.message };
  const managerPerson = manager.data.get(managerId)?.people;

  // One cycle per member per month per type: a stable, human-readable label.
  const monthTag = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .replace("-", "");
  const cycleLabel = `${reviewType}-${monthTag}`;

  const cycle = await openReviewCycle({
    teamMemberId,
    managerId,
    reviewType,
    cycleLabel,
  });
  if (!cycle.selfId || !cycle.managerId)
    return { ok: false, error: "Could not open the review cycle." };

  await recordAudit({
    table: "performance_reviews",
    recordId: cycle.managerId,
    operation: "insert",
    actor: admin.email,
    context: { via: "send_review_now", review_type: reviewType, cycle_label: cycleLabel },
  });

  const typeName = REVIEW_TYPE_NAMES[reviewType] ?? "Performance review";
  const selfLink = `${SITE_ORIGIN}/surveys/${reviewSurveySlug({ rater_kind: "self", review_type: reviewType })}?review=${cycle.selfId}`;
  const managerLink = `${SITE_ORIGIN}/surveys/${reviewSurveySlug({ rater_kind: "manager", review_type: reviewType })}?review=${cycle.managerId}`;

  if (subjectPerson?.email) {
    await sendTransactionalEmail({
      to: [subjectPerson.email],
      subject: `${typeName}: your self-assessment`,
      html:
        `<p>It is time for your ${typeName.toLowerCase()}.</p>` +
        `<p>Please complete your self-assessment. Your manager sees it only after they finish their own review.</p>` +
        `<p><a href="${selfLink}">Start your self-assessment</a></p>` +
        `<p>You can also find it under Reviews in the team portal.</p>`,
    });
  }
  if (managerPerson?.email) {
    await sendTransactionalEmail({
      to: [managerPerson.email],
      subject: `${typeName} to complete: ${subjectName}`,
      html:
        `<p>A ${typeName.toLowerCase()} for <strong>${subjectName}</strong> is ready.</p>` +
        `<p>Draft your review, then finalize it. ${subjectName} sees it only once finalized.</p>` +
        `<p><a href="${managerLink}">Start the review</a></p>`,
    });
  }

  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return {
    ok: true,
    message: managerPerson?.email
      ? `${typeName} sent to ${subjectName} and their manager.`
      : `${typeName} opened. No manager email on file, so no manager notification was sent.`,
  };
}

// ---------------------------------------------------------------------------
// Inline shelf edits. The roster shelf writes one field at a time via
// updateTeamMember; the fields live across three tables (people, team_members,
// positions), so this routes each key to the right table. Title is an attribute
// of the shared `positions` catalog, so a title change is a REPOINT of
// team_members.position_id (pick an existing row, or create one), never an
// in-place rename that would hit every co-holder and open requisition. Level is
// the person's own (team_members.career_level, HR.1): three people share
// "Senior Software Engineer", and a level on the title would force them to one.

const STATUS_VALUES = ["active", "pre_start", "on_leave", "notice", "terminated", "alumni"];
const STAGE_VALUES = ["pre_boarding", "probation", "full_time", "declined_offer", "rescinded", "failed_probation"];
const TYPE_VALUES = ["full_time", "part_time", "contract", "intern", "temp", "advisor"];

// Free-text/scalar columns, split by owning table. Anything not listed is
// ignored, so a stray key from the client can never write an unexpected column.
const PEOPLE_KEYS = ["first_name", "last_name", "preferred_name", "email", "phone", "linkedin_url", "city", "country"] as const;
const TM_KEYS = [
  "status", "employment_stage", "employment_type", "work_location", "start_date", "contract_start_date",
  "probation_ends_on", "end_date", "termination_reason", "termination_note", "manager_id", "department_id", "position_id", "career_level",
] as const;
const PEOPLE_FIELDS = new Set<string>(PEOPLE_KEYS);
const TM_FIELDS = new Set<string>(TM_KEYS);
const DATE_FIELDS = new Set(["start_date", "contract_start_date", "probation_ends_on", "end_date"]);

// One nullable string per listed column, read off the lists so the two cannot drift.
export type TeamMemberPatch = Partial<Record<(typeof PEOPLE_KEYS)[number] | (typeof TM_KEYS)[number], string | null>>;

// Empty string means "cleared" -> null; otherwise trim. Keeps the DB free of
// blank strings so "no value" is always null.
function toNullable(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

// A save that changed a name part says the shown name it wrote, so the drawer's
// header and "Shown as" line follow without waiting for the page to reload.
export async function updateTeamMember(
  teamMemberId: string,
  patch: TeamMemberPatch,
): Promise<{ ok: true; shownName?: string } | { ok: false; error: string }> {
  const { user: admin } = await requirePermission("org.people");
  if (!teamMemberId) return { ok: false, error: "Missing team member." };

  const peoplePatch: Record<string, unknown> = {};
  const tmPatch: Record<string, unknown> = {};

  for (const [key, raw] of Object.entries(patch)) {
    const value = toNullable(raw);
    if (DATE_FIELDS.has(key) && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return { ok: false, error: "Enter a valid date." };
    }
    if (key === "status" && value && !STATUS_VALUES.includes(value)) return { ok: false, error: "Unknown status." };
    if (key === "employment_stage" && value && !STAGE_VALUES.includes(value)) return { ok: false, error: "Unknown stage." };
    if (key === "employment_type" && value && !TYPE_VALUES.includes(value)) return { ok: false, error: "Unknown type." };
    if (key === "career_level" && value && !isCareerLevel(value)) return { ok: false, error: "Unknown level." };
    if (key === "email" && value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return { ok: false, error: "Enter a valid email." };
    if (key === "linkedin_url" && value && !externalHref(value)) return { ok: false, error: LINKEDIN_NOT_A_LINK };
    if (key === "termination_reason" && value && !isLeavingReason(value)) return { ok: false, error: "Choose Resigned or Terminated." };
    if (key === "termination_note") {
      const note = parseTerminationNote(value);
      if (!note.ok) return note;
    }
    const refusal =
      namePartRefusal(key, value) ?? (key === "manager_id" && value ? await reportingLineRefusal(teamMemberId, value) : null);
    if (refusal) return { ok: false, error: refusal };

    if (PEOPLE_FIELDS.has(key)) peoplePatch[key] = key === "linkedin_url" ? externalHref(value) : value;
    else if (TM_FIELDS.has(key)) tmPatch[key] = value;
  }

  if (Object.keys(tmPatch).length > 0) {
    const { error } = await updateTeamMembers(tmPatch).eq("id", teamMemberId);
    if (error) {
      console.error("[talent] team_members update failed:", error.message);
      return { ok: false, error: "Could not save. Please try again." };
    }
    await recordAudit({ table: "team_members", recordId: teamMemberId, operation: "update", actor: admin.email, newData: tmPatch });
  }

  let shownName: string | undefined;
  if (Object.keys(peoplePatch).length > 0) {
    // A failed read of either stops the save: the shown name is built from the parts.
    const person = await orError(Promise.all([teamMemberPeople([teamMemberId]), teamMemberNameParts([teamMemberId])]));
    if (person.error) return { ok: false, error: person.error.message };
    const personId = person.data[0].get(teamMemberId)?.person_id;
    if (!personId) return { ok: false, error: "No linked person to update." };
    const shown = shownNameAfter(person.data[1].get(teamMemberId)?.people ?? null, peoplePatch);
    if (shown) peoplePatch.display_name = shownName = shown;
    peoplePatch.updated_at = new Date().toISOString();
    const { error } = await updatePeople(peoplePatch).eq("id", personId);
    if (error) {
      console.error("[talent] people update failed:", error.message);
      // Surface the most common conflict (email is unique) in plain language.
      const msg = /duplicate|unique/i.test(error.message) ? "That email is already used by another person." : "Could not save. Please try again.";
      return { ok: false, error: msg };
    }
    await recordAudit({ table: "people", recordId: personId, operation: "update", actor: admin.email, newData: peoplePatch });
  }

  revalidatePath("/admin/talent/team");
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return shownName ? { ok: true, shownName } : { ok: true };
}

export type PositionResult =
  | { ok: true; position: { id: string; title: string } }
  | { ok: false; error: string };

// Create a new catalog title and point this one person at it. The new position
// inherits department + employment type from the member so the catalog row is
// internally consistent. Used by the shelf's "New title…" path, which asks for
// the title only: the level is the person's (career_level) and whether they
// manage people is counted from the reporting lines (HR.1), so the catalog's
// level and is_people_manager are left at their defaults.
export async function createAndAssignPosition(
  teamMemberId: string,
  input: { title: string },
): Promise<PositionResult> {
  const { user: admin } = await requirePermission("org.people");
  if (!teamMemberId) return { ok: false, error: "Missing team member." };
  const title = (input.title ?? "").trim();
  if (!title) return { ok: false, error: "Enter a title." };

  const member = await orError(Promise.all([teamMemberDepartments([teamMemberId]), teamMemberEmploymentTypes([teamMemberId])]));
  // Abort if the id no longer resolves — otherwise we'd insert an orphan catalog
  // row with null dept/type, no-op the repoint, and falsely report success.
  if (member.error) return { ok: false, error: member.error.message };
  const department = member.data[0].get(teamMemberId);
  const employmentType = member.data[1].get(teamMemberId)?.employment_type;
  if (!department || !employmentType) return { ok: false, error: "Team member not found." };

  // Keep slug unique within the catalog: take the kebab of the title, and if it
  // (or numbered variants) already exist, use the next free suffix.
  let slug = slugify(title) || "position";
  const { data: clashes, error: clashErr } = await companyOs.from("positions").select("slug").ilike("slug", `${slug}%`);
  if (clashErr) return { ok: false, error: clashErr.message };
  const taken = new Set(((clashes as { slug: string | null }[] | null) ?? []).map((r) => r.slug));
  if (taken.has(slug)) {
    let i = 2;
    while (taken.has(`${slug}-${i}`)) i++;
    slug = `${slug}-${i}`;
  }

  const { data: created, error: insErr } = await companyOs
    .from("positions")
    .insert({
      title,
      slug,
      active: true,
      department_id: department.department_id,
      employment_type: employmentType,
    })
    .select("id, title")
    .maybeSingle();
  if (insErr || !created) {
    console.error("[talent] position insert failed:", insErr?.message);
    return { ok: false, error: "Could not create the title." };
  }

  const { error: repErr } = await updateTeamMembers({ position_id: created.id })
    .eq("id", teamMemberId);
  if (repErr) {
    console.error("[talent] position repoint failed:", repErr.message);
    return { ok: false, error: "Title created but could not assign it." };
  }

  await recordAudit({
    table: "positions",
    recordId: created.id as string,
    operation: "insert",
    actor: admin.email,
    newData: { title, slug },
    context: { via: "team_shelf", team_member_id: teamMemberId },
  });
  await recordAudit({
    table: "team_members",
    recordId: teamMemberId,
    operation: "update",
    actor: admin.email,
    newData: { position_id: created.id },
    context: { via: "team_shelf_new_position" },
  });

  revalidatePath("/admin/talent/team");
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return {
    ok: true,
    position: { id: created.id as string, title: created.title as string },
  };
}
