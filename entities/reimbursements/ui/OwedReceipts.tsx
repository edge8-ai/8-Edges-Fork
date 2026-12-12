// A claim's receipts for a leaver (O1.159): what each was, what it came to and
// the name of the file behind it, and nothing to press. Opening a receipt's
// file is an action of the owner's (reimbursements.mine), which a leaver no
// longer holds, so the file is named, not linked. Removed receipts are left
// out: they count toward nothing, and the leaver cannot act on them.
import { Badge } from "@/kernel/ui/Badge";
import { CLAIM_CATEGORY_LABEL } from "../lib/categories";
import type { MyItem } from "../lib/my-claims";
import { ItemValue, LostReceiptNote } from "./ItemValue";

export function OwedReceipts({ items }: { items: MyItem[] }) {
  const shown = items.filter((i) => i.removed === null);
  if (shown.length === 0) return <div className="admin-empty">No receipts on this claim.</div>;
  return (
    <div className="admin-list">
      {shown.map((item) => {
        const files = item.documents.filter((d) => d.replacedAt === null).map((d) => d.filename);
        return (
          <div key={item.id} className="admin-list-row">
            <div className="admin-list-main u-stack u-gap-1">
              <div className="admin-list-title">{item.label}</div>
              <div className="admin-list-sub">{CLAIM_CATEGORY_LABEL[item.category]}</div>
              {item.declined && (
                <span>
                  <Badge tone="err">Declined</Badge>
                  {item.declineReason && <span className="admin-list-sub"> {item.declineReason}</span>}
                </span>
              )}
              {item.lostReceiptNote && <LostReceiptNote note={item.lostReceiptNote} />}
              {files.length > 0 && <div className="admin-list-sub">Receipt · {files.join(", ")}</div>}
            </div>
            <div className="admin-list-aside admin-list-aside--wraps">
              <ItemValue item={item} declined={item.declined} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
