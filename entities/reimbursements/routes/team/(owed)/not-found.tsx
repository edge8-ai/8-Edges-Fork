import Link from "next/link";
import { OWED_PATH } from "@/entities/reimbursements/lib/paths";

// Route-level 404 for a leaver's view (O1.159): reached by notFound() from a
// claim that is not theirs or no longer owed. Renders inside the (owed)
// layout, so the sidebar stays, and points back to the one page they have,
// never to the Team home they can no longer open.
export default function OwedNotFound() {
  return (
    <div className="admin-content">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-page-title">Not found</h1>
          <p className="admin-page-sub">That claim does not exist, or it is no longer owed to you.</p>
        </div>
      </div>
      <div className="admin-card u-p-4">
        <Link href={OWED_PATH} className="admin-btn">
          Back to money owed to you
        </Link>
      </div>
    </div>
  );
}
