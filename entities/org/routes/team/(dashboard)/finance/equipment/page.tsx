import { requirePermission } from "@/kernel/identity/access-request";
import { mayProp } from "@/kernel/identity/may-prop";
import { PageHead } from "@/kernel/ui/PageHead";
import { listOpenPurchases } from "@/entities/org/lib/equipment-purchases";
import { PurchaseRow } from "./PurchaseRow";

export const metadata = {
  title: "Equipment purchases",
  description: "Approved equipment to order and pay by company bank transfer, and the red invoices still owed.",
};

// /team/finance/equipment: the accountant's list of approved equipment
// purchases (org.equipment-purchase, Dave, 2026-11-28). Order with the
// requester, pay the vendor by company bank transfer, mark it ordered, and
// upload the red invoice PDF when the vendor issues it.
export default async function EquipmentPurchasesPage() {
  // The page's declared permission (ADR 0013).
  const access = await requirePermission("org.equipment-purchase");
  const may = mayProp(access, ["org.equipment-purchase"]);
  const purchases = await listOpenPurchases();

  return (
    <>
      <PageHead
        title="Equipment purchases"
        sub="Approved equipment to buy. Pay the vendor by company bank transfer, never a personal card, and get the red invoice (hóa đơn đỏ) in Edge8's name. These are never reimbursement claims."
      />
      <section className="admin-card admin-section-card">
        {purchases.length === 0 ? (
          <div className="admin-empty">Nothing to buy and no red invoice owed.</div>
        ) : (
          <div className="admin-list">
            {purchases.map((p) => (
              <PurchaseRow key={p.id} purchase={p} may={may} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
