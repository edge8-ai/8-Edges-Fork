// A leaver's shell (O1.159): someone who has left the team and is still owed a
// claim signs in to this and nothing else. It sits beside the Team dashboard,
// not inside it, so no Team page, the ones every team login may open included,
// is reachable from here: they are guarded by the dashboard's layout, which
// sends anyone with no live team record back to this page. The sidebar is the
// Team view's own, with the one row a leaver may open, so the page looks like
// the app they knew. Prototype approved 11 Dec 2026 (O1.159).
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { requirePermission } from "@/kernel/identity/access-request";
import { TeamSidebar } from "@/kernel/shell/TeamSidebar";
import { isSidebarFolded, SIDEBAR_FOLD_COOKIE } from "@/kernel/shell/sidebar-fold";
import { TEAM_APP_METADATA } from "@/kernel/shell/installable-app";
import type { NavSection } from "@/kernel/shell/nav";
import { readOwedPerson } from "@/entities/reimbursements/lib/owed";
import { OWED_PATH } from "@/entities/reimbursements/lib/paths";

export const metadata: Metadata = {
  title: { template: "%s · Edge8 Team", default: "Edge8 Team" },
  description: "What Edge8 still owes you.",
  robots: { index: false, follow: false },
  ...TEAM_APP_METADATA,
};

const OWED_NAV: NavSection[] = [
  { section: null, groups: [{ label: null, items: [{ label: "Money owed to you", href: OWED_PATH, ico: "₫", icon: "receipt", enabled: true }] }] },
];

export default async function OwedLayout({ children }: { children: React.ReactNode }) {
  // The pages' declared permission (ADR 0013); each page asks again, because a
  // layout does not run for every request a page serves.
  const access = await requirePermission("reimbursements.owed");
  if (!access.personId) notFound();
  const person = await readOwedPerson(access.personId);
  return (
    <div className="admin-shell">
      <TeamSidebar
        sections={OWED_NAV}
        name={person.name}
        email={person.email}
        avatarUrl={person.avatarUrl}
        isAdmin={false}
        initialFolded={isSidebarFolded((await cookies()).get(SIDEBAR_FOLD_COOKIE)?.value)}
      />
      <main className="admin-main">{children}</main>
    </div>
  );
}
