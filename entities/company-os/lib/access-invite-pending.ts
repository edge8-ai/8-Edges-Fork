// The Invitations tab's reads and its two writes (AE.4): the pending list,
// Resend and Cancel. The list is pendingInvitations over the auth users, People
// and the live grants; Resend reissues the same invite (or, on an instance that
// cannot send email, a fresh temporary password); Cancel takes back what
// the invite gave, through the same revoke as Settings → Access, deletes the
// login nobody used and the team member row the invite added, and keeps the
// person.
import { companyOs, supabase } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import { recordAudit } from "@/kernel/audit/audit";
import { NAME_COLUMNS, personName } from "@/kernel/config/people-name";
import type { RequestAccess } from "@/kernel/identity/access-request";
import { mintVerifyLink } from "@/kernel/identity/session";
import { issueTemporaryPassword } from "@/kernel/identity/temporary-password-issue";
import { canSendEmail, sendTransactionalEmail } from "@/kernel/messaging/email";
import { deleteTeamMembers, updatePeople } from "@/kernel/identity/writes";
import { revokeGrantAs } from "./access-grant";
import { INVITE_TEAM_STATUS, listAuthUsers, type Result } from "./access-invite";
import { inviteEmail } from "./access-invite-email";
import { INVITE_MARKER, inviteMetadataOf, linkLifetimeHours, pendingInvitations, type Invitation, type InvitedUser } from "./access-invitations";

export async function loadInvitations(now = new Date()): Promise<Invitation[]> {
  const users = (await listAuthUsers()).filter((u) => u.invited_at && !u.last_sign_in_at && inviteMetadataOf(u));
  const emails = users.map((u) => (u.email ?? "").trim().toLowerCase()).filter(Boolean);
  if (emails.length === 0) return [];
  const people = mustRows(await companyOs.from("people").select(`id, ${NAME_COLUMNS}`).in("email", emails), "[access-invite] people");
  const personIds = people.map((p) => p.id);
  const grants =
    personIds.length === 0
      ? []
      : mustRows(
          await companyOs
            .from("access_role_assignments")
            .select("id, person_id, granted_by, role:access_roles(name)")
            .in("person_id", personIds)
            .is("revoked_at", null),
          "[access-invite] access_role_assignments",
        );
  const granterIds = [...new Set(grants.map((g) => g.granted_by).filter((g): g is string => !!g))];
  const granters =
    granterIds.length === 0 ? [] : mustRows(await companyOs.from("people").select(`id, ${NAME_COLUMNS}`).in("id", granterIds), "[access-invite] granters");
  const granterName = new Map(granters.map((p) => [p.id, personName(p)]));
  return pendingInvitations({
    users,
    people: people.map((p) => ({ id: p.id, email: p.email ?? "", name: personName(p) })),
    grants: grants.map((g) => {
      const role = g.role as { name: string } | { name: string }[] | null;
      return {
        id: g.id,
        personId: g.person_id,
        roleName: (Array.isArray(role) ? role[0]?.name : role?.name) ?? "A role",
        grantedByName: g.granted_by ? (granterName.get(g.granted_by) ?? null) : null,
      };
    }),
    now,
    lifetimeHours: linkLifetimeHours(),
  });
}

/** The pending invite behind an auth user, or why there is none. */
async function pending(authUserId: string): Promise<{ user: InvitedUser } | { error: string }> {
  const { data, error } = await supabase.auth.admin.getUserById(authUserId);
  if (error || !data?.user) return { error: "That invitation no longer exists." };
  const user = data.user as InvitedUser;
  if (user.last_sign_in_at) return { error: "They have signed in, so the invitation is no longer pending." };
  if (!user.invited_at || !inviteMetadataOf(user)) return { error: "That login was not made by an invitation from Settings, Access." };
  return { user };
}

export async function resendInvite(access: RequestAccess, authUserId: string): Promise<Result> {
  const found = await pending(authUserId);
  if ("error" in found) return { ok: false, error: found.error };
  const meta = inviteMetadataOf(found.user)!;
  const email = (found.user.email ?? "").trim().toLowerCase();
  const row = (await loadInvitations()).find((i) => i.authUserId === authUserId);
  if (!canSendEmail()) {
    // The login keeps its invite marker; issueTemporaryPassword merges into it.
    const issued = await issueTemporaryPassword({ email, authUserId });
    if (!issued.ok) return { ok: false, error: `A new temporary password could not be set: ${issued.error}` };
    await recordAudit({
      table: "people",
      recordId: row?.personId ?? null,
      operation: "update",
      actor: access.user.email,
      context: { action: "access_invite_temporary_password", auth_user_id: authUserId },
    });
    return { ok: true, message: `New temporary password for ${email}. Give it to them below.`, temporaryPassword: issued.password };
  }
  const inviter = access.personId
    ? mustRows(await companyOs.from("people").select(NAME_COLUMNS).eq("id", access.personId).limit(1), "[access-invite] inviter")[0]
    : null;
  const inviterName = inviter ? personName(inviter) : access.user.email;
  const link = await mintVerifyLink({
    type: "invite",
    email,
    redirectTo: meta.landing === "admin" ? "/admin/reset-password" : "/team/change-password",
    verifyPath: meta.landing === "admin" ? "/admin/verify" : "/team/verify",
    data: { [INVITE_MARKER]: meta },
  });
  if ("error" in link) return { ok: false, error: `The link could not be reissued: ${link.error}` };
  const lifetimeHours = linkLifetimeHours();
  const mail = inviteEmail({ kind: "invite", inviterName, landing: meta.landing, roles: row?.roles ?? [], verifyUrl: link.verifyUrl, lifetimeHours });
  const sent = await sendTransactionalEmail({ to: email, subject: mail.subject, html: mail.html, logBody: mail.logBody, logMeta: { source: "access_invite_resend" } });
  if (!sent) return { ok: false, error: "The email failed to send." };
  await recordAudit({
    table: "people",
    recordId: row?.personId ?? null,
    operation: "update",
    actor: access.user.email,
    context: { action: "access_invite_resent", auth_user_id: authUserId },
  });
  return { ok: true, message: `Invitation sent to ${email} again.` };
}

export async function cancelInvite(access: RequestAccess, authUserId: string, reason: string): Promise<Result> {
  const found = await pending(authUserId);
  if ("error" in found) return { ok: false, error: found.error };
  const meta = inviteMetadataOf(found.user)!;
  const live = meta.grant_ids.length
    ? mustRows(
        await companyOs.from("access_role_assignments").select("id").in("id", meta.grant_ids).is("revoked_at", null),
        "[access-invite] access_role_assignments",
      )
    : [];
  for (const grant of live) {
    const revoked = await revokeGrantAs(access, grant.id, reason);
    // Stop before deleting the login: a grant left live with its login gone
    // would be invisible on this tab and still held.
    if (!revoked.ok) return { ok: false, error: `${revoked.error} The invitation stays.` };
  }
  const taken = await takeBackLogin(access, authUserId, "the unused login");
  if (!taken.ok) return taken;
  // After the login is gone, so a failed delete above leaves the invitation whole.
  const team = await removeInviteTeamRow(meta.team_member_id);
  await recordAudit({
    table: "people",
    recordId: null,
    operation: "update",
    actor: access.user.email,
    context: {
      action: "access_invite_cancelled",
      auth_user_id: authUserId,
      email: found.user.email,
      revoked: live.map((g) => g.id),
      team_member_removed: team.outcome === "removed" ? meta.team_member_id : null,
      reason,
    },
  });
  const cancelled = `Invitation to ${found.user.email} cancelled`;
  switch (team.outcome) {
    case "removed":
      return { ok: true, message: `${cancelled}, with the team membership it added.` };
    case "none":
      return { ok: true, message: `${cancelled}.` };
    case "unrecorded":
      return { ok: true, message: `${cancelled}. It was sent before invitations recorded the team membership they add, so any team membership it added stays.` };
    case "changed":
      return { ok: true, message: `${cancelled}. The team membership it added has changed since, so it stays.` };
    case "failed":
      return { ok: false, error: `${cancelled}, but the team membership it added could not be removed: ${team.error}` };
  }
}

/**
 * Takes a login back once its grants are revoked: unlinks People from it, then
 * deletes it, putting the link back when the delete fails. Cancel ends this
 * way, and so does a join link's Remove (join-settle.ts), so the order and the
 * relink are written once. `login` names it in the error ("the unused login").
 */
export async function takeBackLogin(access: RequestAccess, authUserId: string, login: string): Promise<{ ok: true } | { ok: false; error: string }> {
  // The person stays; only their link to the login goes, so a later invite
  // creates a fresh login and links that one. The link comes off first:
  // people.auth_user_id references auth.users without a cascade, so the login
  // cannot be deleted while a person still points at it (every cancel failed
  // that way until 2026-10-10).
  const { data: unlinked, error: unlinkError } = await updatePeople({ auth_user_id: null }).eq("auth_user_id", authUserId).select("id");
  if (unlinkError) return { ok: false, error: `Their roles were revoked, but People could not be unlinked from the login: ${unlinkError.message}` };
  const { error } = await supabase.auth.admin.deleteUser(authUserId);
  if (error) {
    // Put the link back, so the person is not left without the login they still have.
    const ids = (unlinked ?? []).map((p) => p.id);
    const deleteFailed = `Their roles were revoked, but ${login} could not be deleted: ${error.message || "no reason given"}`;
    if (ids.length) {
      const { error: relinkError } = await updatePeople({ auth_user_id: authUserId }).in("id", ids);
      if (relinkError) {
        // Nothing else remembers which people pointed at this login, so the
        // audit row is what lets someone link them again by hand.
        await recordAudit({
          table: "people",
          recordId: ids[0] ?? null,
          operation: "update",
          actor: access.user.email,
          context: { action: "access_invite_relink_failed", auth_user_id: authUserId, people: ids, error: relinkError.message },
        });
        return {
          ok: false,
          error: `${deleteFailed}. Putting People's link to the login back failed too (${relinkError.message}), so they are no longer linked to a login that still exists; the audit log names them under access_invite_relink_failed.`,
        };
      }
    }
    return { ok: false, error: deleteFailed };
  }
  return { ok: true };
}

type TeamRowOutcome = { outcome: "removed" | "none" | "unrecorded" | "changed" } | { outcome: "failed"; error: string };

/**
 * Deletes the team row the invite added, and only that row, while it still has
 * the status the invite gave it: a row someone has since moved on (or removed)
 * is theirs now, not the invite's.
 */
async function removeInviteTeamRow(teamMemberId: string | null | undefined): Promise<TeamRowOutcome> {
  if (teamMemberId === undefined) return { outcome: "unrecorded" };
  if (teamMemberId === null) return { outcome: "none" };
  const { data, error } = await deleteTeamMembers().eq("id", teamMemberId).eq("status", INVITE_TEAM_STATUS).select("id");
  if (error) return { outcome: "failed", error: error.message };
  return { outcome: (data ?? []).length > 0 ? "removed" : "changed" };
}
