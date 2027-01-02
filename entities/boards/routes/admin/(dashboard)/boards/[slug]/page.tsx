import { requirePermission } from "@/kernel/identity/access-request";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead } from "@/kernel/ui/PageHead";
import { personIdForEmailOrNull } from "@/kernel/identity/person-by-email";
import { getBoardBySlug, listBoardManageOptions } from "@/entities/boards/lib/data";
import { Workboard } from "@/entities/boards/ui/Workboard";
import { moveCardColumn } from "@/entities/boards";

export const metadata = {
  title: "Board",
  description: "A task board.",
};

export default async function BoardDetailPage(props: { params: Promise<{ slug: string }> }) {
  // The page's declared permission (ADR 0013).
  const access = await requirePermission("boards.open");
  const params = await props.params;
  const detail = await getBoardBySlug(params.slug);
  if (!detail) notFound();
  const options = await listBoardManageOptions();

  // The viewer's own person row, so cards freshly assigned to them wear "New".
  const viewerPersonId = await personIdForEmailOrNull(access.user?.email, "boards viewer");

  const { board } = detail;
  return (
    <>
      <PageHead
        eyebrow={<Link href="/admin/boards">← Boards</Link>}
        title={board.name}
        sub={
          board.client_name
            ? `Client board · ${board.client_name}`
            : "Cards move, promises get kept."
        }
      />
      {/* No borders here: the admin surface draws the same board plain (spec "Faces and borders",
          ADR 0021); only the team surface asks the faces seam, and this page never does. */}
      <Workboard
        data={detail}
        onMove={moveCardColumn}
        extras
        canManage
        teamOptions={options.team}
        clientOptions={options.clients}
        programOptions={options.programs}
        viewerPersonId={viewerPersonId}
      />
    </>
  );
}
