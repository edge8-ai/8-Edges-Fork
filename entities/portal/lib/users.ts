// Client-side user management (PR 3): a portal ADMIN manages their own
// company's users. Every function re-checks the caller holds the admin role
// for the target company (entities/portal/lib/roles.ts) before touching anything, and
// all provisioning runs through the same engine the Edge8 admin UI uses
// (lib/admin/portal-invite.ts): auth user minted once, scanner-proof invite
// email via /portal/verify, revoke bans the auth user on last membership.
//
// Guards beyond the role gate:
//   - a client admin can only ever act inside their own company scope
//   - invites can never target Edge8 admins or active team members
//     (loadPortalTarget refuses both)
//   - you cannot revoke or re-role yourself (no self-lockout; Edge8 does that)

import { peopleOnFile } from "@/kernel/data/people";
import { mustRows, orError } from "@/kernel/data/read";
import { portalRead } from "@/entities/portal/lib/data";
import { peopleByEmail } from "@/kernel/identity/person-by-email";
import { linkPersonToCompany, personCompanyLinkIds } from "@/entities/contacts";
import type { PortalActor } from "@/kernel/identity/portal-auth";
import { isPortalAdmin, ROLE_DENIED } from "@/entities/portal/lib/roles";
// Straight to the module, not through `@/entities/company-os`: the shared invite
// engine imports the admin auth guard, which does not belong behind a door other
// entities read labels through. ME-12 gives it a home of its own.
import { invitePortalMemberCore, resendPortalLinkCore, revokePortalMemberCore } from "@/entities/crm";
import { portalStatusesFor, type PortalStatus } from "@/entities/crm";
import { recordAudit } from "@/kernel/audit/audit";
import { one } from "@/kernel/config/embedded";
import { insertPeople, updatePortalMembers } from "@/kernel/identity/writes";
import { NAME_COLUMNS, personName } from "@/kernel/config/people-name";

type Result = { ok: true; message: string } | { ok: false; error: string };

const ASSIGNABLE_ROLES = ["admin", "contributor", "viewer"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export function isAssignableRole(v: string): v is AssignableRole {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(v);
}

export type CompanyUser = {
  personId: string;
  name: string;
  email: string;
  role: string;
  membershipStatus: string; // active | revoked
  accessStatus: PortalStatus; // none | invited | active (has signed in)
  isSelf: boolean;
};

type MemberRow = {
  person_id: string;
  role: string;
  status: string;
  people: {
    id: string;
    display_name: string | null;
    full_name: string | null;
    preferred_name: string | null;
    email: string;
    auth_user_id: string | null;
  } | Array<{
    id: string;
    display_name: string | null;
    full_name: string | null;
    preferred_name: string | null;
    email: string;
    auth_user_id: string | null;
  }> | null;
};

// The company's portal users, for the Users page. Admin-only.
export async function listCompanyUsers(
  actor: PortalActor,
  companyId: string,
): Promise<CompanyUser[] | null> {
  if (!isPortalAdmin(actor, companyId)) return null;
  // The limited path adds the companies this actor administers, so the company
  // asked for only narrows that. A failed read raises: an empty list would say
  // that nobody at the client can sign in.
  const rows = mustRows(
    await portalRead(actor, "company_portal_members", `person_id, role, status, people:people!person_id(id, ${NAME_COLUMNS}, auth_user_id)`)
      .eq("company_id", companyId)
      .order("created_at", { ascending: true }),
    "[portal] company users",
  ) as unknown as MemberRow[];

  const portalStatus = await portalStatusesFor(rows.map((r) => one(r.people)?.auth_user_id));

  return rows.flatMap((r) => {
    const p = one(r.people);
    if (!p) return [];
    return [{
      personId: p.id,
      // The address has its own column; the name never repeats it (S.16.26).
      name: personName({ ...p, email: null }),
      email: p.email,
      role: r.role,
      membershipStatus: r.status,
      accessStatus: portalStatus(p.auth_user_id),
      isSelf: p.id === actor.personId,
    }];
  });
}

// Invite by name + email. Finds or creates the person, ensures the CRM link,
// then runs the shared invite engine with the chosen role.
export async function inviteCompanyUser(
  actor: PortalActor,
  input: { companyId: string; name: string; email: string; role: string },
): Promise<Result> {
  if (!isPortalAdmin(actor, input.companyId)) return { ok: false, error: ROLE_DENIED };
  if (!isAssignableRole(input.role)) return { ok: false, error: "Pick a role." };
  const email = input.email?.trim().toLowerCase();
  const name = input.name?.trim();
  if (!email || !email.includes("@")) return { ok: false, error: "A valid email is required." };
  if (!name) return { ok: false, error: "A name is required." };

  // Find (by email, unarchived) or create the person. This is the one lookup
  // here with no company to filter on, because the person may be new to the
  // client. All it tells the client is whether the invite can go ahead. A
  // failed lookup refuses the invite: taken as "not on file", it would create
  // the same contact a second time.
  const lookup = await peopleByEmail(email, { archived: "include" });
  const found = lookup.data?.at(0);
  const onFile = await orError(peopleOnFile([found?.id]));
  const lookupError = lookup.error ?? onFile.error;
  if (lookupError) {
    console.error("[portal] people read failed:", lookupError.message);
    return { ok: false, error: "Could not look up this email. Try again." };
  }
  const existing = found && onFile.data?.get(found.id);
  let personId: string;
  if (existing && !existing.archived_at) {
    personId = existing.id;
  } else if (existing) {
    return { ok: false, error: "This email belongs to an archived contact. Ask Edge8 to restore it." };
  } else {
    const { data: created, error } = await insertPeople({ email, full_name: name, source: "portal_user_invite" })
      .select("id")
      .single();
    if (error || !created) return { ok: false, error: "Could not create the contact." };
    personId = created.id as string;
  }

  // Ensure the CRM link the invite engine requires (portal members are always
  // known company contacts).
  const { data: link, error: linkError } = await personCompanyLinkIds(personId, input.companyId);
  if (linkError) {
    console.error("[portal] person_companies read failed:", linkError.message);
    return { ok: false, error: "Could not check the contact's link to your company. Try again." };
  }
  if ((link ?? []).length === 0) {
    const { error } = await linkPersonToCompany(personId, input.companyId, "employee");
    if (error) return { ok: false, error: "Could not link the contact to your company." };
  }

  const via = actor.impersonation ? `${actor.impersonation.adminEmail} (assume: ${actor.email})` : actor.email;
  return invitePortalMemberCore(personId, input.companyId, via, "portal_ui", input.role);
}

export async function resendCompanyUserInvite(
  actor: PortalActor,
  input: { companyId: string; personId: string },
): Promise<Result> {
  if (!isPortalAdmin(actor, input.companyId)) return { ok: false, error: ROLE_DENIED };
  const refusal = await refuseNonMember(actor, input.personId, input.companyId);
  if (refusal) return { ok: false, error: refusal };
  return resendPortalLinkCore(input.personId, input.companyId, actor.email, "portal_ui");
}

export async function revokeCompanyUser(
  actor: PortalActor,
  input: { companyId: string; personId: string },
): Promise<Result> {
  if (!isPortalAdmin(actor, input.companyId)) return { ok: false, error: ROLE_DENIED };
  if (input.personId === actor.personId) {
    return { ok: false, error: "You cannot revoke your own access. Ask Edge8." };
  }
  const refusal = await refuseNonMember(actor, input.personId, input.companyId);
  if (refusal) return { ok: false, error: refusal };
  return revokePortalMemberCore(input.personId, input.companyId, actor.email, "portal_ui");
}

export async function setCompanyUserRole(
  actor: PortalActor,
  input: { companyId: string; personId: string; role: string },
): Promise<Result> {
  if (!isPortalAdmin(actor, input.companyId)) return { ok: false, error: ROLE_DENIED };
  if (!isAssignableRole(input.role)) return { ok: false, error: "Unknown role." };
  if (input.personId === actor.personId) {
    return { ok: false, error: "You cannot change your own role. Ask Edge8." };
  }
  const { data, error } = await updatePortalMembers({ role: input.role, updated_at: new Date().toISOString() })
    .eq("person_id", input.personId)
    .eq("company_id", input.companyId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, error: "Could not update the role." };
  await recordAudit({
    table: "portal_members",
    recordId: data.id as string,
    operation: "update",
    actor: actor.email,
    context: { action: "portal_role_change", person_id: input.personId, company_id: input.companyId, role: input.role, via: "portal_ui" },
  });
  return { ok: true, message: `Role set to ${input.role}.` };
}

// Why this person may not be managed here, or null when they are a member of the
// company. A failed read says that it failed, not that they are no member.
async function refuseNonMember(actor: PortalActor, personId: string, companyId: string): Promise<string | null> {
  const { data, error } = await portalRead(actor, "company_portal_members", "id")
    .eq("person_id", personId)
    .eq("company_id", companyId)
    .limit(1);
  if (error) {
    console.error("[portal] portal_members read failed:", error.message);
    return "Could not check your company's users. Try again.";
  }
  return (data ?? []).length > 0 ? null : "Not a member of your company.";
}
