import { notFound } from "next/navigation";
import { requirePermission } from "@/kernel/identity/access-request";
import { PageHead } from "@/kernel/ui/PageHead";
import { approvedStillToPay, listOwedClaims } from "@/entities/reimbursements/lib/owed";
import { readOwnBankDetails } from "@/entities/reimbursements/lib/own-bank-details";
import { owedClaimPath } from "@/entities/reimbursements/lib/paths";
import { ClaimList } from "@/entities/reimbursements/ui/ClaimList";
import { ClaimTotal } from "@/entities/reimbursements/ui/ItemValue";
import { OwedBankDetails } from "@/entities/reimbursements/ui/OwedBankDetails";

export const metadata = {
  title: "Money owed to you",
  description: "The claims Edge8 still owes you, and where each one stands.",
};

// /team/owed (O1.159): what a leaver is still owed. Their own claims Edge8 has
// not paid, each with the status line My claims shows, what is approved and
// still to pay, and the bank details it is paid to, all read-only. Every read
// is filtered to the reader's own person id; nothing here writes. When the
// last claim is paid the Leaver role goes with it, and this page refuses them.
export default async function OwedPage() {
  // The page's declared permission (ADR 0013).
  const access = await requirePermission("reimbursements.owed");
  if (!access.personId) notFound();
  const [claims, bank] = await Promise.all([listOwedClaims(access.personId), readOwnBankDetails(access.personId)]);

  return (
    <>
      <PageHead
        title="Money owed to you"
        sub="The claims Edge8 still owes you, and where each one stands. You can sign in here until the last one is paid."
        action={
          <span className="u-stack u-gap-1 u-items-end">
            <span className="admin-label">Approved, still to pay</span>
            <ClaimTotal totalVnd={approvedStillToPay(claims)} large />
          </span>
        }
      />
      <div className="u-grid-2-1">
        <section className="admin-card admin-section-card">
          <ClaimList claims={claims} hrefOf={owedClaimPath} empty="Nothing is owed to you. Every claim has been paid." />
        </section>
        <section className="admin-card admin-section-card">
          <OwedBankDetails details={bank} />
        </section>
      </div>
    </>
  );
}
