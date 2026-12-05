// Joining the team through a join link (I2.299.4, ADR 0038): the two public
// steps behind /team/join/[token]. Whoever opens a link has no session and no
// person yet, so the link's token is the guard: requireJoinLink is the first
// thing both actions do, and everything after it re-checks what the token
// cannot vouch for (the email's domain, who that email already is, and the
// sealed token the email carried).
//
// Submit writes nothing: it emails a sealed, hour-long link to the address
// typed in, at most once every ten minutes per address. Finish claims one of
// the link's uses in the database, then makes the joiner the way sendInvite
// makes an invitee (a People record, a team row and a login carrying the invite
// marker, which names the link's maker as the inviter), with no roles, in pre_start,
// and records the joiner for Settings → Access to settle. A join that fails
// after the claim undoes what it made, a People record it created included, and
// hands the use back, once. A People record that was there before the join (a
// CRM contact) is only unlinked from the login, never deleted.
import { companyOs, supabase } from "@/kernel/data/supabase";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { recordAudit } from "@/kernel/audit/audit";
import { getSiteOrigin } from "@/kernel/config/site-origin";
import { publish } from "@/kernel/events";
import { peopleByEmail } from "@/kernel/identity/person-by-email";
import { mintVerifyLink } from "@/kernel/identity/session";
import { PORTAL_STATUSES } from "@/kernel/identity/team-statuses";
import { deletePeople, deleteTeamMembers, updatePeople } from "@/kernel/identity/writes";
import { sendTransactionalEmail } from "@/kernel/messaging/email";
import { listAuthUsers } from "./access-invite";
import { INVITE_MARKER, type InviteMetadata } from "./access-invitations";
import { addNewcomer, nothingLanded, type Landed } from "./access-newcomer";
import { joinEmail } from "./join-email";
import { joinLinkPath } from "./join-link-token";
import { findLiveJoinLink, type JoinLink } from "./join-links";
import { domainAllowed, JOIN_EMAIL_EVERY_MINUTES, JOIN_REFUSED, joinPlan, type Identity, type JoinFailure, type JoinInput } from "./join-plan";
import { readJoinClaim, sealJoinClaim, type JoinClaim } from "./join-signed";

/** The sent-email log's source for a join email; the per-address throttle reads it back. */
export const JOIN_EMAIL_SOURCE = "join_link";
/** The status a joiner's team row starts in: on the Team pages, not yet counted as current staff. */
export const JOINER_TEAM_STATUS = "pre_start";
/** Where a joiner lands once the login is made: the Team surface's set-password page. */
export const JOINER_LANDING = "/team/change-password";

export const JOIN_SEND_FAILED = "The email could not be sent. Try again in a few minutes.";
export const JOIN_FAILED = "Joining could not be finished, and nothing was kept. Open the link in your email again in a few minutes.";

export type JoinGate = { ok: true; link: JoinLink } | JoinFailure;

/**
 * The guard of both public join steps (ADR 0038): the live link a token opens,
 * or the one neutral refusal. A token that is malformed, unknown, revoked,
 * expired or used up is refused before anything else is read or written. A
 * failed read throws: it is an error, not a refusal.
 */
export async function requireJoinLink(token: unknown, now = new Date()): Promise<JoinGate> {
  const link = typeof token === "string" ? await findLiveJoinLink(token, now) : null;
  return link ? { ok: true, link } : JOIN_REFUSED;
}

/**
 * Whether a join email went to this address in the last ten minutes, read from
 * the log sendTransactionalEmail writes. That log has a row only for an address
 * it can place on a CRM timeline (a People record, or a CRM company at its
 * domain), so an address it cannot place is not throttled here; the firewall
 * rule on POST /team/join/* (I2.299.7) is the outer limit for those.
 */
async function sentRecently(email: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - JOIN_EMAIL_EVERY_MINUTES * 60_000).toISOString();
  const rows = mustRows(
    await companyOs
      .from("interactions")
      .select("id")
      .eq("kind", "email")
      .eq("metadata->>source", JOIN_EMAIL_SOURCE)
      .eq("metadata->>to", email)
      .gte("occurred_at", since)
      .limit(1),
    "[join] recent join emails",
  );
  return rows.length > 0;
}

export type SubmitResult = { ok: true; sentTo: string } | JoinFailure;

/** The form's step: check the domain and the throttle, then email the sealed link. Writes nothing. */
export async function submitJoin(token: string, link: JoinLink, input: JoinInput, now = new Date()): Promise<SubmitResult> {
  const allowed = domainAllowed(input.email, link.allowedDomains);
  const recentlySent = allowed ? await sentRecently(input.email, now) : false;
  // requireJoinLink admitted the link, so it is live.
  const plan = joinPlan({ step: "submit", link: "live", domainAllowed: allowed, recentlySent });
  if (plan.outcome === "refused") return JOIN_REFUSED;
  // One went out minutes ago: the page says "check your email" again and sends nothing.
  if (plan.outcome === "already-sent") return { ok: true, sentTo: input.email };

  // Sealed, so the address carries nothing readable about who asked (join-signed.ts).
  const sealed = await sealJoinClaim({ linkId: link.id, email: input.email, fullName: input.fullName }, Math.floor(now.getTime() / 1000));
  const finishUrl = `${await getSiteOrigin()}${joinLinkPath(token)}?finish=${sealed}`;
  const mail = joinEmail({ fullName: input.fullName, finishUrl });
  // The person who asked for this email is waiting for it, so it goes at once:
  // it answers their request and is not a team message held for working hours.
  const sent = await sendTransactionalEmail({
    to: input.email,
    subject: mail.subject,
    html: mail.html,
    logBody: mail.logBody,
    logMeta: { source: JOIN_EMAIL_SOURCE },
  });
  if (!sent) return { ok: false, error: JOIN_SEND_FAILED, code: "failed" };
  return { ok: true, sentTo: input.email };
}

type Who = { identity: Identity; personId: string | null; removedSinceIssued: boolean };

/**
 * Who an email already is (join-plan.ts names the five answers), and whether
 * it was removed from this link at or after `issuedAt`, when its token was
 * issued. Every read raises on failure.
 */
async function whoIs(email: string, linkId: string, issuedAt: Date): Promise<Who> {
  const [peopleRead, users] = await Promise.all([
    // Archived rows count, as they do for an invitation: the oldest is reused.
    peopleByEmail<{ id: string; auth_user_id: string | null }>(email, { columns: "id, auth_user_id", archived: "include" }),
    listAuthUsers(),
  ]);
  const people = mustRows(peopleRead, "[join] people by email");
  const teamRows = await mustPagesIn<{ person_id: string; status: string }>(
    people.map((p) => p.id),
    "[join] team rows",
    (slice, from, to) => companyOs.from("team_members").select("person_id, status").in("person_id", slice).order("id").range(from, to),
  );
  // A Remove keeps the People record, so it is found by the same ids. A token
  // issued before the Remove was in the removed joiner's inbox all along.
  const removals = await mustPagesIn<{ id: string }>(people.map((p) => p.id), "[join] removals since the token was issued", (slice, from, to) =>
    companyOs
      .from("join_link_joiners")
      .select("id")
      .eq("link_id", linkId)
      .in("person_id", slice)
      .gte("removed_at", issuedAt.toISOString())
      .order("id")
      .range(from, to),
  );
  const removedSinceIssued = removals.length > 0;
  const hasLogin = people.some((p) => p.auth_user_id) || users.some((u) => (u.email ?? "").trim().toLowerCase() === email);
  if (teamRows.some((t) => PORTAL_STATUSES.includes(t.status))) return { identity: "staff", personId: null, removedSinceIssued };
  // Every other status a team row can hold (terminated, alumni) is someone who has left.
  if (teamRows.length > 0) return { identity: "left", personId: null, removedSinceIssued };
  if (hasLogin) return { identity: "login", personId: null, removedSinceIssued };
  if (people[0]) return { identity: "contact", personId: people[0].id, removedSinceIssued };
  return { identity: "nobody", personId: null, removedSinceIssued };
}

export type FinishResult = { ok: true; next: string } | JoinFailure;
/** What makeJoiner answers: its error is for the log, never the page, which shows JOIN_FAILED. */
type JoinerStep = { ok: true; next: string } | { ok: false; error: string };

/**
 * What a join made, so a failed one can be taken back. createdPersonId is set
 * only when this join inserted the People record: two Finish presses at the same
 * instant for a new address each make one, and the one that fails must not leave
 * a duplicate. A record the join reused is never in it, so undo never deletes it.
 * joinerRowId is there so that anything failing after the joiner row (the
 * audit, say) still takes it back, before the team row it names.
 */
type Made = Landed & { joinerRowId: string | null };

/**
 * The finishing step: believe the sealed token, re-check everything, claim a
 * use, make the joiner, and answer the address that signs them in and opens the
 * set-password page. The joiner is never sent a second email.
 */
export async function finishJoin(link: JoinLink, sealedToken: string, now = new Date()): Promise<FinishResult> {
  const claim = await readJoinClaim(sealedToken, Math.floor(now.getTime() / 1000));
  const sameLink = claim?.linkId === link.id;
  const allowed = claim ? domainAllowed(claim.email, link.allowedDomains) : false;
  // Who the email is is read only for a token we believe, for this link, at an allowed domain.
  const who = claim && sameLink && allowed ? await whoIs(claim.email, link.id, claim.issuedAt) : null;
  const plan = joinPlan({
    step: "finish",
    link: "live",
    believed: claim !== null,
    sameLink,
    domainAllowed: allowed,
    identity: who?.identity ?? null,
    removedSinceIssued: who?.removedSinceIssued === true,
  });
  if (plan.outcome === "sign-in") return { ok: false, error: plan.message, code: "on-team" };
  if (plan.outcome !== "join") return JOIN_REFUSED;
  const joiner = claim as JoinClaim;
  // The planner decided whether to reuse a People record; whoIs read which one.
  const reusePersonId = plan.person === "reuse" ? (who?.personId ?? null) : null;
  if (plan.person === "reuse" && !reusePersonId) throw new Error("[join] the plan reuses a People record, but none was read");

  // The cap is claimed in the database, where two joiners cannot both pass it.
  const claimed = await companyOs.rpc("claim_join_link_use", { p_link_id: link.id });
  if (claimed.error) {
    console.error("[join] claim_join_link_use failed:", claimed.error.message);
    return { ok: false, error: JOIN_FAILED, code: "failed" };
  }
  // No row: the link was revoked, expired or filled since the page was opened.
  if ((claimed.data ?? []).length === 0) return JOIN_REFUSED;

  const made: Made = { ...nothingLanded(), joinerRowId: null };
  let failure: string;
  try {
    const joined = await makeJoiner(link, joiner, reusePersonId, made, now);
    if (joined.ok) return joined;
    failure = joined.error;
  } catch (err) {
    failure = err instanceof Error ? err.message : String(err);
  }
  console.error("[join] joining failed after the claim:", failure);
  await undo(made);
  await releaseUse(link.id);
  return { ok: false, error: JOIN_FAILED, code: "failed" };
}

/** The writes of a join, in order, each recorded in `made` as it lands. */
async function makeJoiner(link: JoinLink, joiner: JoinClaim, reusePersonId: string | null, made: Made, now: Date): Promise<JoinerStep> {
  // People, the team row, the login and the People link: the sequence an
  // invitation runs (access-newcomer.ts), writing into `made` as each lands.
  let next = "";
  const added = await addNewcomer({
    email: joiner.email,
    fullName: joiner.fullName,
    source: "join_link",
    personId: reusePersonId,
    team: { employmentType: link.employmentType, status: JOINER_TEAM_STATUS },
    landed: made,
    // The login, made the way an invitation makes one: the invite marker names
    // the link's maker as the inviter and the team row the join added, which is
    // what Cancel and I2.299.5's Remove read to take it back. No roles: grant_ids
    // is empty. No email either: the joiner already pressed a button.
    login: async ({ teamMemberId }) => {
      const metadata: InviteMetadata = { grant_ids: [], inviter_person_id: link.createdBy, landing: "team", team_member_id: teamMemberId };
      const login = await mintVerifyLink({
        type: "invite",
        email: joiner.email,
        redirectTo: JOINER_LANDING,
        // Redeemed at once by the auth callback, which sets the session cookie
        // and goes on to the set-password page.
        verifyPath: "/api/auth/callback",
        data: { [INVITE_MARKER]: metadata },
      });
      if ("error" in login) return { ok: false, error: `login: ${login.error}` };
      if (!login.userId) return { ok: false, error: "login: no user came back" };
      next = `${login.verifyUrl}&next=${encodeURIComponent(JOINER_LANDING)}`;
      return { ok: true, userId: login.userId, link: true };
    },
  });
  if (!added.ok) return added;
  if (added.linkError) return { ok: false, error: `people link: ${added.linkError}` };
  const { personId, teamMemberId } = added;
  // addNewcomer was given a team row to make, so it answers one; say so if not.
  if (!teamMemberId) return { ok: false, error: "team row: none came back" };

  const joinerRow = await companyOs
    .from("join_link_joiners")
    .insert({ link_id: link.id, person_id: personId, team_member_id: teamMemberId, joined_at: now.toISOString() })
    .select("id")
    .single();
  if (joinerRow.error) return { ok: false, error: `join_link_joiners: ${joinerRow.error.message}` };
  made.joinerRowId = joinerRow.data.id;

  await recordAudit({
    table: "people",
    recordId: personId,
    operation: "update",
    actor: joiner.email,
    context: { action: "join_link_join", link_id: link.id, link_label: link.label, employment_type: link.employmentType, inviter_person_id: link.createdBy },
  });
  // Tell the people who hold access.manage, in the admin inbox (I2.299.5), after
  // the joiner row, so a notice never names a join that was taken back. The join
  // has landed by now, so nothing about the notice may undo it: the bus already
  // keeps a subscriber's failure from the publisher, and this catch keeps a
  // refused payload from turning a finished join into a failed one.
  try {
    await publish("join_link.joined", { teamMemberId, personId, name: joiner.fullName, linkLabel: link.label });
  } catch (err) {
    console.error("[join] telling the access managers failed:", err instanceof Error ? err.message : String(err));
  }
  return { ok: true, next };
}

/**
 * Take back what a failed join made: the joiner row, the People link, the
 * login, the team row, then a People record the join created, last, once the
 * rows that name it are gone. Each step is logged, not thrown, so the use is
 * still handed back.
 */
async function undo(made: Made): Promise<void> {
  if (made.joinerRowId) {
    const { error } = await companyOs.from("join_link_joiners").delete().eq("id", made.joinerRowId);
    if (error) console.error("[join] undo: deleting the joiner row failed:", error.message);
  }
  if (made.linkedPersonId) {
    const { error } = await updatePeople({ auth_user_id: null }).eq("id", made.linkedPersonId);
    if (error) console.error("[join] undo: unlinking People from the login failed:", error.message);
  }
  if (made.authUserId) {
    const { error } = await supabase.auth.admin.deleteUser(made.authUserId);
    if (error) console.error("[join] undo: deleting the login failed:", error.message);
  }
  if (made.teamMemberId) {
    const { error } = await deleteTeamMembers().eq("id", made.teamMemberId);
    if (error) console.error("[join] undo: deleting the team row failed:", error.message);
  }
  if (made.createdPersonId) {
    const { error } = await deletePeople().eq("id", made.createdPersonId);
    if (error) console.error("[join] undo: deleting the People record this join made failed:", error.message);
  }
}

/**
 * Hand a claimed use back. release_join_link_use checks no claim identity, so a
 * second call would let the link admit one more than its cap (db-review on
 * I2.299.2): finishJoin calls this exactly once, and only after a claim that
 * succeeded and a join that then failed.
 */
async function releaseUse(linkId: string): Promise<void> {
  const { error } = await companyOs.rpc("release_join_link_use", { p_link_id: linkId });
  if (error) console.error("[join] release_join_link_use failed:", error.message);
}
