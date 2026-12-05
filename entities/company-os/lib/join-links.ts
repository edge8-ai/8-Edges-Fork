// A join link (I2.299, ADR 0038): its row, what makes it live, and the reads
// and writes of it. Settings → Access → Invitations lists the live links,
// makes one and revokes one (I2.299.3): the actions in join-link-actions.ts
// guard with access.manage and hand their access to these, and the page reads
// the list with access.explain. Making a link returns its address once: only
// the token's hash is written (join-link-token.ts). The join page finds a link
// by its token, and the finishing step by its id (I2.299.4).
import { companyOs } from "@/kernel/data/supabase";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { recordAudit } from "@/kernel/audit/audit";
import { NAME_COLUMNS, personName, type NamedPerson } from "@/kernel/config/people-name";
import { getSiteOrigin } from "@/kernel/config/site-origin";
import { companyDomainOf } from "@/kernel/identity/free-mail";
import type { RequestAccess } from "@/kernel/identity/access-request";
import { canSendEmail } from "@/kernel/messaging/email";
import { joinLinkWindow, type JoinLinkTerms, type JoinLinkType, type NewJoinLinkInput } from "./join-link-plan";
import { hashJoinToken, isJoinTokenShaped, joinLinkPath, newJoinToken } from "./join-link-token";

const JOIN_LINK_COLUMNS = "id, label, employment_type, allowed_domains, expires_at, cap, use_count, created_by, created_at, revoked_at" as const;

type JoinLinkRow = {
  id: string;
  label: string;
  employment_type: string;
  allowed_domains: string[];
  expires_at: string;
  cap: number | null;
  use_count: number;
  created_by: string;
  created_at: string;
  revoked_at: string | null;
};

/** A join link as the app reads it: what it allows, how many have joined through it, and who made it. */
export type JoinLink = JoinLinkTerms & {
  id: string;
  useCount: number;
  /** The admin who made it: a joiner's inviter. */
  createdBy: string;
  createdAt: string;
};

/**
 * Whether a link still admits anyone: not revoked, not past its expiry, and
 * under its cap. The card lists exactly these links and the join page accepts
 * exactly these, so the two cannot disagree about which doors are open. The
 * finishing step's claim (company_os.claim_join_link_use) asks the same three
 * questions again in the database, where two joiners cannot both pass a cap.
 */
export function isLiveJoinLink(link: Pick<JoinLinkRow, "revoked_at" | "expires_at" | "cap" | "use_count">, now: Date): boolean {
  if (link.revoked_at !== null) return false;
  if (new Date(link.expires_at).getTime() <= now.getTime()) return false;
  return link.cap === null || link.use_count < link.cap;
}

function toJoinLink(row: JoinLinkRow): JoinLink {
  return {
    id: row.id,
    label: row.label,
    employmentType: row.employment_type as JoinLinkType,
    allowedDomains: row.allowed_domains,
    expiresAt: row.expires_at,
    cap: row.cap,
    useCount: row.use_count,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

/**
 * The live link a token opens, or null when the token is malformed, matches no
 * link, or its link is revoked, expired or used up. A malformed token is
 * refused before any read. A failed read throws: it is not "no such link".
 * I2.299.4's requireJoinLink(token) is this, refusing on null.
 */
export async function findLiveJoinLink(token: string, now = new Date()): Promise<JoinLink | null> {
  if (!isJoinTokenShaped(token)) return null;
  const rows = mustRows(
    await companyOs.from("join_links").select(JOIN_LINK_COLUMNS).eq("token_hash", hashJoinToken(token)).limit(1),
    "[join-links] join_links by token",
  );
  const row = rows[0];
  return row && isLiveJoinLink(row, now) ? toJoinLink(row) : null;
}

/** Why an instance with no email sender offers no New join link, and why Create refuses there. */
export const JOIN_LINKS_NEED_EMAIL =
  "This instance cannot send email, so it cannot make join links: a joiner proves their address by opening a link we email them. Use Invite someone instead.";

/** Whether this instance can make join links: a joiner finishes through an email, so it needs a sender. */
export const joinLinksAvailable = () => canSendEmail();

/**
 * The domain the drawer fills in: the domain of the admin's own work email,
 * the company's domain on every instance without configuring one. Empty when
 * their address is a personal mailbox, so they type it.
 */
export const defaultJoinDomain = (email: string | null | undefined) => companyDomainOf(email) ?? "";

export type JoinLinkRowView = JoinLink & { madeBy: string };

/** The live links, newest first, with the name of whoever made each. */
export async function loadJoinLinks(now = new Date()): Promise<JoinLinkRowView[]> {
  const rows = mustRows(
    await companyOs
      .from("join_links")
      .select(JOIN_LINK_COLUMNS)
      .is("revoked_at", null)
      .gt("expires_at", now.toISOString())
      .order("created_at", { ascending: false }),
    "[join-links] join_links",
  ).filter((r) => isLiveJoinLink(r, now));
  if (rows.length === 0) return [];
  const makerIds = [...new Set(rows.map((r) => r.created_by))];
  const makers = await mustPagesIn<NamedPerson & { id: string }>(
    makerIds,
    "[join-links] makers",
    (slice, from, to) => companyOs.from("people").select(`id, ${NAME_COLUMNS}`).in("id", slice).order("id").range(from, to),
  );
  const name = new Map(makers.map((p) => [p.id, personName(p)]));
  return rows.map((r) => ({ ...toJoinLink(r), madeBy: name.get(r.created_by) ?? "Unknown" }));
}

/** Makes a link from the parsed drawer input. The address comes back this once, beside the link. */
export async function createJoinLink(
  access: RequestAccess,
  input: NewJoinLinkInput,
  now = new Date(),
): Promise<{ ok: true; link: JoinLink; address: string } | { ok: false; error: string }> {
  if (!joinLinksAvailable()) return { ok: false, error: JOIN_LINKS_NEED_EMAIL };
  if (!access.personId) return { ok: false, error: "Your login has no People record, so a link cannot name who made it." };
  const token = newJoinToken();
  const { createdAt, expiresAt } = joinLinkWindow(now, input.days);
  const inserted = await companyOs
    .from("join_links")
    .insert({
      token_hash: hashJoinToken(token),
      label: input.label,
      employment_type: input.employmentType,
      allowed_domains: input.allowedDomains,
      created_at: createdAt,
      expires_at: expiresAt,
      cap: input.cap,
      created_by: access.personId,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) return { ok: false, error: `The link could not be made: ${inserted.error?.message ?? "no row came back"}` };
  // The audit names what the link allows; the token and its hash stay out of it.
  await recordAudit({
    table: "join_links",
    recordId: inserted.data.id,
    operation: "insert",
    actor: access.user.email,
    newData: { label: input.label, employment_type: input.employmentType, allowed_domains: input.allowedDomains, expires_at: expiresAt, cap: input.cap },
  });
  return {
    ok: true,
    link: {
      id: inserted.data.id,
      label: input.label,
      employmentType: input.employmentType,
      allowedDomains: input.allowedDomains,
      expiresAt,
      cap: input.cap,
      useCount: 0,
      createdBy: access.personId,
      createdAt,
    },
    address: `${await getSiteOrigin()}${joinLinkPath(token)}`,
  };
}

/** Turns a link off at once. A revoked link stays revoked: a new one is made instead. */
export async function revokeJoinLink(access: RequestAccess, linkId: string, now = new Date()): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (!access.personId) return { ok: false, error: "Your login has no People record, so the revoke cannot name who did it." };
  const res = await companyOs
    .from("join_links")
    .update({ revoked_at: now.toISOString(), revoked_by: access.personId })
    .eq("id", linkId)
    .is("revoked_at", null)
    .select("id, label");
  if (res.error) return { ok: false, error: `The link could not be revoked: ${res.error.message}` };
  const link = res.data?.[0];
  if (!link) return { ok: false, error: "That link is already turned off." };
  await recordAudit({ table: "join_links", recordId: link.id, operation: "update", actor: access.user.email, oldData: { revoked_at: null }, newData: { revoked: true } });
  return { ok: true, message: `${link.label} is revoked. Its address no longer works.` };
}
