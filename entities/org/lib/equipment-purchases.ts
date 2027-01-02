// Equipment purchases on the server: the list the accountant works from, the
// notices an approval sends, and Monday's stalled list for the approver (Dave,
// 2026-11-28). The rules themselves are in ./equipment-purchase-rules.ts.
//
// Recipients are found by permission, never by name: the accountant is whoever
// holds org.equipment-purchase without org.equipment-approve, the approver
// whoever holds org.equipment-approve. A Lark DM goes to a person's Lark
// address when their record has one, since an outside accountant's own email is
// not a Lark account.
import { companyOs } from "@/kernel/data/supabase";
import { peopleGreetingsWithEmail, peopleLarkEmails } from "@/kernel/data/people";
import { mustRows } from "@/kernel/data/read";
import { greetingName, NAME_COLUMNS, personName, type GreetedPerson, type NamedPerson } from "@/kernel/config/people-name";
import { getSiteOrigin } from "@/kernel/config/site-origin";
import { formatDate, humanize } from "@/kernel/ui/format";
import { peopleHolding } from "@/kernel/identity/people-holding";
import { notify, type NotifyResult } from "@/kernel/messaging/router";
import {
  accountantApprovalText,
  requesterApprovalText,
  stallOf,
  stalledDigestText,
  type PurchaseFacts,
  type Stall,
} from "./equipment-purchase-rules";

export const PURCHASES_PATH = "/team/finance/equipment";
export const EQUIPMENT_ADMIN_PATH = "/admin/operations/equipment";

const PURCHASE_COLUMNS =
  "id, type, reason, needed_by, status, created_at, decided_at, decided_by, decision_note, ordered_at, ordered_by, equipment_id, invoice_number, invoice_file_path";

export type Purchase = PurchaseFacts & {
  id: string;
  type: string;
  reason: string | null;
  needed_by: string | null;
  decided_by: string | null;
  decision_note: string | null;
  ordered_by: string | null;
  invoice_number: string | null;
  person: ({ id: string } & NamedPerson) | null;
};

/**
 * Every purchase still in hand: approved and not yet delivered, or delivered
 * without its red invoice. Oldest decision first, so the longest wait leads.
 */
export async function listOpenPurchases(): Promise<Purchase[]> {
  const rows = mustRows(
    await companyOs
      .from("equipment_requests")
      .select(`${PURCHASE_COLUMNS}, person:people!equipment_requests_person_id_fkey(id, ${NAME_COLUMNS})`)
      .or("status.eq.approved,and(status.eq.fulfilled,invoice_file_path.is.null)")
      .order("decided_at", { ascending: true, nullsFirst: false }),
    "[org/equipment] open purchases",
  );
  return rows as unknown as Purchase[];
}

type Recipient = { id: string; email: string | null; lark_email: string | null } & GreetedPerson;

async function people(ids: string[]): Promise<Recipient[]> {
  const [greetings, larkEmails] = await Promise.all([peopleGreetingsWithEmail(ids), peopleLarkEmails(ids)]);
  return [...greetings.values()].map((p) => ({ ...p, lark_email: larkEmails.get(p.id)?.lark_email ?? null }));
}

const larkAddress = (p: Recipient) => p.lark_email ?? p.email;

/** The accountants who buy: holders of the purchase atom who are not also approvers. */
async function accountants(): Promise<Recipient[]> {
  const [buyers, approvers] = await Promise.all([peopleHolding("org.equipment-purchase"), peopleHolding("org.equipment-approve")]);
  return people(buyers.filter((id) => !approvers.includes(id)));
}

export type ApprovalNotices = { requester: NotifyResult | null; accountants: NotifyResult[] };

/**
 * Tells the requester and each accountant that a request was approved. Called
 * after the approval has landed, so it never throws: a notice that did not go
 * is logged and returned, and the approval stands.
 */
export async function noticeApproval(requestId: string): Promise<ApprovalNotices> {
  const out: ApprovalNotices = { requester: null, accountants: [] };
  try {
    const { data, error } = await companyOs
      .from("equipment_requests")
      .select("id, type, reason, needed_by, person_id")
      .eq("id", requestId)
      .maybeSingle();
    if (error || !data) throw new Error(error?.message ?? "request not found");
    const [requester] = await people([data.person_id]);
    const buyers = await accountants();
    const item = humanize(data.type).toLowerCase();
    const requesterName = requester ? personName(requester, "the requester") : "the requester";
    const accountantName = buyers.length === 1 ? personName(buyers[0], null) : null;

    const requesterAddress = requester ? larkAddress(requester) : null;
    if (requester && requesterAddress) {
      out.requester = await notify({
        kind: "org.equipment-approved",
        to: { person: requesterAddress },
        message: requesterApprovalText({ greeting: greetingName(requester, "there"), item, accountant: accountantName }),
        subject: `Your ${item} request is approved`,
        dedupeKey: `org:equipment-approved:${requestId}:requester`,
        category: "people_ops",
      });
    }

    const url = `${await getSiteOrigin()}${PURCHASES_PATH}`;
    for (const a of buyers) {
      const address = larkAddress(a);
      if (!address) continue;
      out.accountants.push(
        await notify({
          kind: "org.equipment-approved",
          to: { person: address },
          message: accountantApprovalText({
            greeting: greetingName(a, "there"),
            requester: requesterName,
            item,
            reason: data.reason,
            neededBy: data.needed_by ? formatDate(data.needed_by) : null,
            url,
          }),
          subject: `Equipment to buy: ${item} for ${requesterName}`,
          dedupeKey: `org:equipment-approved:${requestId}:accountant:${a.id}`,
          category: "people_ops",
        }),
      );
    }
    if (buyers.length === 0) console.warn("[org/equipment] nobody holds org.equipment-purchase, so no accountant heard about", requestId);
  } catch (err) {
    console.error("[org/equipment] approval notices failed", requestId, err instanceof Error ? err.message : err);
  }
  return out;
}

export type StalledReport = { stalled: number; sent: number; failed: { subject: string; error: string }[] };

/** Monday's list: one Lark DM to each approver naming every stalled request; nothing when none stalled. */
export async function sendStalledDigest(today: string): Promise<StalledReport> {
  const rows = mustRows(
    await companyOs
      .from("equipment_requests")
      .select(`${PURCHASE_COLUMNS}, person:people!equipment_requests_person_id_fkey(id, ${NAME_COLUMNS})`)
      .in("status", ["pending", "approved", "fulfilled"])
      .order("created_at", { ascending: true }),
    "[org/equipment] stalled requests",
  ) as unknown as Purchase[];

  const lines: { who: string; item: string; stall: Stall }[] = [];
  for (const r of rows) {
    const stall = stallOf(r, today);
    if (stall) lines.push({ who: personName(r.person, "Someone"), item: humanize(r.type).toLowerCase(), stall });
  }
  const report: StalledReport = { stalled: lines.length, sent: 0, failed: [] };
  const text = stalledDigestText(lines, `${await getSiteOrigin()}${EQUIPMENT_ADMIN_PATH}`);
  if (!text) return report;

  const approvers = await people(await peopleHolding("org.equipment-approve"));
  if (approvers.length === 0) console.warn("[org/equipment] nobody holds org.equipment-approve, so nobody heard about", lines.length, "stalled requests");
  for (const a of approvers) {
    const address = larkAddress(a);
    if (!address) continue;
    const res = await notify({
      kind: "org.equipment-stalled",
      to: { person: address },
      message: text,
      subject: `${lines.length} stalled equipment ${lines.length === 1 ? "request" : "requests"}`,
      dedupeKey: `org:equipment-stalled:${a.id}:${today}`,
      category: "people_ops",
    });
    if (res.status === "failed") report.failed.push({ subject: personName(a, "an approver"), error: res.error });
    else report.sent++;
  }
  return report;
}

export type DeliverableItem = { id: string; label: string };

/** Items on the register that can be handed out against a request: in stock, unassigned, not archived. */
export async function listDeliverableItems(): Promise<DeliverableItem[]> {
  const rows = mustRows(
    await companyOs
      .from("equipment")
      .select("id, asset_tag, name")
      .eq("status", "in_stock")
      .is("current_holder_id", null)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    "[org/equipment] deliverable items",
  ) as { id: string; asset_tag: string; name: string }[];
  return rows.map((r) => ({ id: r.id, label: `${r.asset_tag} · ${r.name}` }));
}
