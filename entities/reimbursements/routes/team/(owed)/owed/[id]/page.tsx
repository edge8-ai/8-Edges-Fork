import { notFound } from "next/navigation";
import { requirePermission } from "@/kernel/identity/access-request";
import { isUnpaid } from "@/entities/reimbursements/lib/claim-rules";
import { noticeTone } from "@/entities/reimbursements/lib/claim-moves";
import { isClaimId } from "@/entities/reimbursements/lib/claim-labels";
import { readMyClaim } from "@/entities/reimbursements/lib/my-claims";
import { readOwnBankDetails } from "@/entities/reimbursements/lib/own-bank-details";
import { OWED_PATH } from "@/entities/reimbursements/lib/paths";
import { ClaimCard, ClaimDetail } from "@/entities/reimbursements/ui/ClaimDetail";
import { OwedBankDetails } from "@/entities/reimbursements/ui/OwedBankDetails";
import { OwedReceipts } from "@/entities/reimbursements/ui/OwedReceipts";

export const metadata = {
  title: "Claim",
  description: "One of the claims Edge8 still owes you: where it is, its receipts and its history.",
};

// /team/owed/[id] (O1.159): one claim a leaver is still owed, read-only. The
// owner's page without a control: no edit, no withdraw, no file to open, no
// bank details to change. A claim that is not the reader's, or one that is no
// longer owed (paid, rejected, or a draft never sent), is a 404, exactly like
// one that does not exist.
export default async function OwedClaimPage(props: { params: Promise<{ id: string }> }) {
  // The page's declared permission (ADR 0013).
  const access = await requirePermission("reimbursements.owed");
  if (!access.personId) notFound();
  const { id } = await props.params;
  if (!isClaimId(id)) notFound();
  // readMyClaim filters on the reader's own person id in the query, so the
  // claim and the bank details below are both theirs.
  const claim = await readMyClaim(id, access.personId);
  if (!claim || !isUnpaid(claim.status)) notFound();
  const bank = await readOwnBankDetails(access.personId);

  return (
    <ClaimDetail
      claim={claim}
      back={{ href: OWED_PATH, label: "Money owed to you" }}
      totalVnd={claim.totalVnd}
      ratePending={claim.ratePending}
      notices={
        <div className={`admin-alert admin-alert--${noticeTone(claim.status)}`} role="status">
          <span className="u-strong">{claim.line}</span>
        </div>
      }
      receipts={<OwedReceipts items={claim.items} />}
      actions={
        <ClaimCard>
          <OwedBankDetails details={bank} />
        </ClaimCard>
      }
    />
  );
}
