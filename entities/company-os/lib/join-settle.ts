// Settling the people who joined through a join link (I2.299.5, ADR 0038).
// A joiner lands in pre_start with no roles and a join_link_joiners row that
// is neither confirmed nor removed; Settings → Access → Invitations lists them
// under Joined by link until an admin settles each one.
//
// Each settle first claims the joiner row by stamping it, on the condition that
// nobody has settled it, and writes nothing else until that claim lands. Then
// Confirm moves the team row to active (so they count as current staff) and
// grants any roles picked through grantRoleTo (the grant rules and audit of
// every other grant). Remove does what an invitation's Cancel does (revoke
// their grants, unlink People, delete the login) and deletes the team row the
// join made; its stamp says who, when and why. Remove never hands a use back to
// the link: a removal frees nothing on the cap, so a link cannot admit more
// people than it was made for (spec story 40).
//
// Nothing here asks who is calling: join-settle-actions.ts guards with
// access.manage and hands the access in, as access-grant.ts expects.
import { z } from "zod";
import { companyOs } from "@/kernel/data/supabase";
import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { recordAudit } from "@/kernel/audit/audit";
import { publish } from "@/kernel/events";
import { NAME_COLUMNS, personName, type NamedPerson } from "@/kernel/config/people-name";
import { granteeRefusal } from "@/kernel/identity/access-grants";
import type { RequestAccess } from "@/kernel/identity/access-request";
import { CURRENT_TEAM_STATUSES, PORTAL_STATUSES } from "@/kernel/identity/team-statuses";
import { deleteTeamMembers, updateTeamMembers } from "@/kernel/identity/writes";
import { grantRoleTo, loadGrantableRoles, revokeGrantAs, type GrantableRole } from "./access-grant";
import { takeBackLogin } from "./access-invite-pending";
import { Reason, REASON_MAX, REASON_MIN } from "./access-reason";
import { JOINER_TEAM_STATUS } from "./join";
import { JOIN_LINK_TYPES, typeLabel, type JoinLinkType } from "./join-link-plan";

/** The status Confirm moves a joiner's team row to: current staff, as an invitation's team row starts. */
export const CONFIRMED_TEAM_STATUS = "active";

/** One unsettled joiner as the Joined by link card shows them. */
export type JoinerRowView = {
  id: string;
  personId: string;
  name: string;
  email: string;
  linkLabel: string;
  /** The type the link joins people as; null when the link could not be read, so the card says Unknown rather than guess. */
  employmentType: JoinLinkType | null;
  joinedAt: string;
};

export type SettleResult = { ok: true; message: string } | { ok: false; error: string };

export const ConfirmJoinerInput = z
  .object({
    joinerId: z.string().uuid("That joiner is not valid."),
    roleKeys: z.array(z.string().min(1).max(80)).max(20).default([]),
    // The reason the grant rows record; only asked for when roles are picked.
    reason: z.string().trim().max(REASON_MAX).default(""),
  })
  .refine((v) => v.roleKeys.length === 0 || v.reason.length >= REASON_MIN, { message: "Say why they get these roles, in a few words.", path: ["reason"] });
export type ConfirmJoinerInput = z.output<typeof ConfirmJoinerInput>;

export const RemoveJoinerInput = z.object({
  joinerId: z.string().uuid("That joiner is not valid."),
  reason: Reason,
});
export type RemoveJoinerInput = z.output<typeof RemoveJoinerInput>;

/** Whether a link's employment type is one of the four a link may carry. */
const isJoinLinkType = (raw: string | undefined): raw is JoinLinkType => (JOIN_LINK_TYPES as readonly (string | undefined)[]).includes(raw);

/**
 * The joiners nobody has confirmed or removed yet, newest first, less any whose
 * team row has ended (a status outside PORTAL_STATUSES, such as terminated or
 * alumni). Whoever ended that row from the team record settled them, so they
 * are not waiting for anyone here; neither Confirm nor Remove applies to them,
 * and listing them would keep the tab's count up for good (decided in review,
 * 2026-12-03). A joiner whose team row is gone is still listed, for Remove.
 */
export async function loadUnsettledJoiners(): Promise<JoinerRowView[]> {
  // Page by page: one read stops at PostgREST's thousand rows, which would cut
  // the list and the tab's count. The id breaks ties so pages never overlap.
  const unsettledRows = await mustPages<{ id: string; link_id: string; person_id: string; team_member_id: string | null; joined_at: string }>(
    "[join-settle] join_link_joiners",
    (from, to) =>
      companyOs
        .from("join_link_joiners")
        .select("id, link_id, person_id, team_member_id, joined_at")
        .is("confirmed_at", null)
        .is("removed_at", null)
        .order("joined_at", { ascending: false })
        .order("id")
        .range(from, to),
  );
  const teamIds = [...new Set(unsettledRows.flatMap((r) => (r.team_member_id ? [r.team_member_id] : [])))];
  const teams = await mustPagesIn<{ id: string; status: string }>(teamIds, "[join-settle] team_members", (slice, from, to) =>
    companyOs.from("team_members").select("id, status").in("id", slice).order("id").range(from, to),
  );
  const ended = new Set(teams.filter((t) => !PORTAL_STATUSES.includes(t.status)).map((t) => t.id));
  const rows = unsettledRows.filter((r) => !r.team_member_id || !ended.has(r.team_member_id));
  if (rows.length === 0) return [];
  const [links, people] = await Promise.all([
    mustPagesIn<{ id: string; label: string; employment_type: string }>(
      [...new Set(rows.map((r) => r.link_id))],
      "[join-settle] join_links",
      (slice, from, to) => companyOs.from("join_links").select("id, label, employment_type").in("id", slice).order("id").range(from, to),
    ),
    mustPagesIn<NamedPerson & { id: string }>(
      [...new Set(rows.map((r) => r.person_id))],
      "[join-settle] people",
      (slice, from, to) => companyOs.from("people").select(`id, ${NAME_COLUMNS}`).in("id", slice).order("id").range(from, to),
    ),
  ]);
  const linkOf = new Map(links.map((l) => [l.id, l]));
  const personOf = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => {
    const link = linkOf.get(r.link_id);
    const person = personOf.get(r.person_id);
    const type = link?.employment_type;
    return {
      id: r.id,
      personId: r.person_id,
      name: personName(person),
      email: person?.email ?? "",
      linkLabel: link?.label ?? "A join link",
      // A link that was not read (or carries a type no link may) is shown as Unknown, never guessed.
      employmentType: isJoinLinkType(type) ? type : null,
      joinedAt: r.joined_at,
    };
  });
}

type JoinerRow = { id: string; person_id: string; team_member_id: string | null; confirmed_at: string | null; removed_at: string | null };

/** The joiner row, with what the person is called, or why it cannot be settled. */
async function unsettled(joinerId: string, doing: "confirm" | "remove"): Promise<{ row: JoinerRow; name: string; authUserId: string | null } | { error: string }> {
  const row = mustRows(
    await companyOs.from("join_link_joiners").select("id, person_id, team_member_id, confirmed_at, removed_at").eq("id", joinerId).limit(1),
    "[join-settle] join_link_joiners",
  )[0];
  if (!row) return { error: "That joiner no longer exists." };
  if (row.removed_at) return { error: "They were already removed." };
  if (row.confirmed_at) {
    return {
      error:
        doing === "remove"
          ? "They are confirmed, so Remove no longer applies: a confirmed employee leaves through their team record."
          : "They are already confirmed.",
    };
  }
  const person = mustRows(
    await companyOs.from("people").select(`auth_user_id, ${NAME_COLUMNS}`).eq("id", row.person_id).limit(1),
    "[join-settle] people",
  )[0];
  return { row, name: personName(person), authUserId: person?.auth_user_id ?? null };
}

/** What a settle says when another admin's claim landed between its read and its own. */
const SETTLED_MEANWHILE = "Someone settled them a moment ago. Reload to see how.";

type ConfirmStamp = { confirmed_at: string | null; confirmed_by: string | null };
type RemoveStamp = { removed_at: string | null; removed_by: string | null; remove_reason: string | null };

/**
 * Claim a joiner row for one settle by stamping it, on the condition that
 * nobody has confirmed or removed it. The update matches no row once another
 * settle's claim has landed, which is how a second admin learns, before
 * writing anything else, that the joiner is no longer theirs to settle.
 */
async function claim(joinerId: string, stamp: ConfirmStamp | RemoveStamp): Promise<"claimed" | "settled" | { error: string }> {
  const { data, error } = await companyOs
    .from("join_link_joiners")
    .update(stamp)
    .eq("id", joinerId)
    .is("confirmed_at", null)
    .is("removed_at", null)
    .select("id");
  if (error) return { error: error.message };
  return (data ?? []).length > 0 ? "claimed" : "settled";
}

/**
 * Hand a claim back after a step behind it failed, so the joiner is listed
 * again to settle. Only the stamp this settle wrote is cleared (matched on its
 * own time), and a failure is logged: the error the admin sees is the step's.
 */
async function handBack(joinerId: string, cleared: ConfirmStamp | RemoveStamp, column: "confirmed_at" | "removed_at", stampedAt: string): Promise<void> {
  const { error } = await companyOs.from("join_link_joiners").update(cleared).eq("id", joinerId).eq(column, stampedAt);
  if (error) console.error(`[join-settle] handing back the ${column} claim failed:`, error.message);
}

/** The joiner's team row, or null when it is gone. */
async function teamRow(teamMemberId: string | null): Promise<{ id: string; status: string; employment_type: string } | null> {
  if (!teamMemberId) return null;
  return (
    mustRows(
      await companyOs.from("team_members").select("id, status, employment_type").eq("id", teamMemberId).limit(1),
      "[join-settle] team_members",
    )[0] ?? null
  );
}

/**
 * Confirm a joiner: stamp the joiner row, move the team row from pre_start to
 * active, then grant each picked role. Every role is checked before anything is
 * written (one the confirmer may not grant, or Super Admin for a type it may not
 * go to, refuses the whole Confirm), so a grant that still fails is a database
 * error, reported with what did land.
 */
export async function confirmJoiner(access: RequestAccess, input: ConfirmJoinerInput, now = new Date()): Promise<SettleResult> {
  if (!access.personId) return { ok: false, error: "Your login has no People record, so the confirmation cannot name who did it." };
  const found = await unsettled(input.joinerId, "confirm");
  if ("error" in found) return { ok: false, error: found.error };
  const team = await teamRow(found.row.team_member_id);
  if (!team) return { ok: false, error: `${found.name}'s team membership is gone, so there is nothing to confirm. Remove them instead.` };
  // Confirm makes them current staff, so it settles only a row still waiting
  // (pre_start, moved to active below) or one already current from their team
  // record. A row moved off the team (terminated, alumni) is refused: confirming
  // it would say "counts as current staff" of someone who does not.
  const current = (CURRENT_TEAM_STATUSES as readonly string[]).includes(team.status);
  if (team.status !== JOINER_TEAM_STATUS && !current) {
    return {
      ok: false,
      error: `${found.name}'s team membership is ${team.status.replace(/_/g, " ")} now, so confirming them would not make them current staff. Nothing was changed.`,
    };
  }

  const keys = [...new Set(input.roleKeys)];
  const grantable = new Map((keys.length ? await loadGrantableRoles(access) : []).map((r) => [r.key, r]));
  const roles: GrantableRole[] = [];
  for (const key of keys) {
    const role = grantable.get(key);
    if (!role) return { ok: false, error: `You cannot grant ${key} here. Nothing was changed.` };
    const notEligible = granteeRefusal(key, { employmentTypes: [team.employment_type] });
    if (notEligible) return { ok: false, error: `${notEligible} ${found.name} joined as ${typeLabel(team.employment_type)}. Nothing was changed.` };
    roles.push(role);
  }

  // The stamp is the claim: it goes before any other write and only lands on
  // an unsettled row, so two admins pressing Confirm (or Confirm and Remove) at
  // once settle it once, and the one who claims second changes nothing.
  const stampedAt = now.toISOString();
  const claimed = await claim(found.row.id, { confirmed_at: stampedAt, confirmed_by: access.personId });
  if (claimed !== "claimed") return { ok: false, error: claimed === "settled" ? SETTLED_MEANWHILE : `${found.name} could not be confirmed: ${claimed.error}` };

  // A row already current (from their team record) is left as it is.
  if (team.status === JOINER_TEAM_STATUS) {
    const moved = await updateTeamMembers({ status: CONFIRMED_TEAM_STATUS }).eq("id", team.id).eq("status", JOINER_TEAM_STATUS).select("id");
    // On either failure the stamp is taken back, so they stay under Joined by link to be confirmed again.
    if (moved.error) {
      await handBack(found.row.id, { confirmed_at: null, confirmed_by: null }, "confirmed_at", stampedAt);
      return { ok: false, error: `${found.name} could not be moved to active: ${moved.error.message}` };
    }
    // No row moved: someone changed it from their team record since it was read.
    if ((moved.data ?? []).length === 0) {
      await handBack(found.row.id, { confirmed_at: null, confirmed_by: null }, "confirmed_at", stampedAt);
      return { ok: false, error: `${found.name}'s team membership changed a moment ago, so nothing was confirmed. Reload to see it.` };
    }
  }

  const granted: string[] = [];
  const grantIds: string[] = [];
  for (const role of roles) {
    const res = await grantRoleTo({ access, personId: found.row.person_id, roleId: role.id, reason: input.reason });
    if (!res.ok) {
      const so = granted.length > 0 ? ` ${granted.join(", ")} ${granted.length === 1 ? "was" : "were"} granted.` : "";
      // They are confirmed all the same, so the other managers' notices close.
      await announceSettled(team.id);
      return { ok: false, error: `${found.name} is confirmed, but ${role.name} could not be granted: ${res.error}${so} Grant the rest from the People tab.` };
    }
    granted.push(res.roleName);
    grantIds.push(res.assignmentId);
  }

  await recordAudit({
    table: "join_link_joiners",
    recordId: found.row.id,
    operation: "update",
    actor: access.user.email,
    context: { action: "join_link_joiner_confirmed", person_id: found.row.person_id, team_member_id: team.id, grants: grantIds },
  });
  await announceSettled(team.id);
  const holding = granted.length > 0 ? `, holding ${granted.join(", ")}` : "";
  return { ok: true, message: `${found.name} is confirmed and counts as current staff${holding}.` };
}

/**
 * Remove a joiner before they are confirmed: claim the joiner row by stamping
 * it removed, then revoke any live grant they hold, unlink People from their
 * login and delete it (Cancel's path), and delete the team row the join made.
 * The People record stays, as Cancel keeps it. Refused for a confirmed joiner,
 * and for one whose team row has moved on from pre_start since: either way they
 * are staff now, and leave through their team record.
 *
 * The claim comes before anything is taken back, and matches only a row nobody
 * has settled, so a Confirm that lands first leaves this Remove touching
 * nothing (review item 13). A step that fails after the claim hands it back, so
 * the joiner stays under Joined by link to be removed again.
 */
export async function removeJoiner(access: RequestAccess, input: RemoveJoinerInput, now = new Date()): Promise<SettleResult> {
  if (!access.personId) return { ok: false, error: "Your login has no People record, so the removal cannot name who did it." };
  const found = await unsettled(input.joinerId, "remove");
  if ("error" in found) return { ok: false, error: found.error };
  const team = await teamRow(found.row.team_member_id);
  if (team && team.status !== JOINER_TEAM_STATUS) {
    return { ok: false, error: `${found.name}'s team membership has moved on from pre-start since they joined, so they leave through their team record.` };
  }

  const stampedAt = now.toISOString();
  const claimed = await claim(found.row.id, { removed_at: stampedAt, removed_by: access.personId, remove_reason: input.reason });
  if (claimed !== "claimed") return { ok: false, error: claimed === "settled" ? SETTLED_MEANWHILE : `${found.name} could not be removed: ${claimed.error}` };
  let taken: { ok: true; revoked: string[] } | { ok: false; error: string };
  try {
    taken = await takeBack(access, found, team, input.reason);
  } catch (err) {
    taken = { ok: false, error: `${found.name} could not be removed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!taken.ok) {
    await handBack(found.row.id, { removed_at: null, removed_by: null, remove_reason: null }, "removed_at", stampedAt);
    return taken;
  }

  await recordAudit({
    table: "join_link_joiners",
    recordId: found.row.id,
    operation: "update",
    actor: access.user.email,
    context: {
      action: "join_link_joiner_removed",
      person_id: found.row.person_id,
      auth_user_id: found.authUserId,
      team_member_removed: team?.id ?? null,
      revoked: taken.revoked,
      reason: input.reason,
    },
  });
  await announceSettled(found.row.team_member_id);
  return { ok: true, message: `${found.name} is removed. Their login and team membership are gone; their People record stays.` };
}

/**
 * Tell the bus a joiner is settled, so the notices every holder of
 * access.manage got when they joined (keyed on the same team row) close. The
 * settle has landed by now, so a refused payload is logged and never turns it
 * into a failure; the bus already keeps a subscriber's failure from here.
 */
async function announceSettled(teamMemberId: string | null): Promise<void> {
  if (!teamMemberId) return;
  try {
    await publish("join_link.settled", { teamMemberId });
  } catch (err) {
    console.error("[join-settle] closing the access managers' notices failed:", err instanceof Error ? err.message : String(err));
  }
}

/**
 * Remove's destructive steps, run only once its claim has landed: revoke the
 * joiner's live grants, take back their login, delete the team row the join
 * made. Each stops at the first failure and says what landed; the caller then
 * hands the claim back. Returns the grants it revoked, for the audit.
 */
async function takeBack(
  access: RequestAccess,
  found: { row: JoinerRow; name: string; authUserId: string | null },
  team: { id: string } | null,
  reason: string,
): Promise<{ ok: true; revoked: string[] } | { ok: false; error: string }> {
  // Read after the claim, so a role granted while the dialog was open is
  // revoked too. A failed read is answered, not thrown, so the claim is handed
  // back rather than left saying they were removed.
  const grants = await companyOs.from("access_role_assignments").select("id").eq("person_id", found.row.person_id).is("revoked_at", null);
  if (grants.error) return { ok: false, error: `${found.name}'s roles could not be read (${grants.error.message}), so nothing was taken back.` };
  const live = (grants.data ?? []).map((g) => g.id);
  for (const id of live) {
    const revoked = await revokeGrantAs(access, id, reason);
    // Stop before the login goes: a grant left live with no login is held and invisible.
    if (!revoked.ok) return { ok: false, error: `${revoked.error} ${found.name} stays under Joined by link.` };
  }
  if (found.authUserId) {
    const login = await takeBackLogin(access, found.authUserId, "their login");
    if (!login.ok) return login;
  }
  if (team) {
    const gone = await deleteTeamMembers().eq("id", team.id).eq("status", JOINER_TEAM_STATUS);
    if (gone.error) return { ok: false, error: `${found.name}'s login is deleted, but the team membership could not be removed: ${gone.error.message}` };
  }
  return { ok: true, revoked: live };
}
