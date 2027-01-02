import { NextResponse } from "next/server";
import { requirePermission } from "@/kernel/identity/access-request";
import { openContractPdf } from "@/entities/org/lib/contracts";

// Opens one of a team member's contract PDFs (T1.107) by redirecting to a
// one-minute signed URL. A contract states pay, so on top of the page's atom
// the reader must hold people.pay; openContractPdf checks it and only signs a
// contract that belongs to the team member in the path. The PDFs live in the
// private employment-contracts bucket, so there is no public URL to them. A read
// that failed answers 503, never "Not found".
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; contractId: string }> },
) {
  const access = await requirePermission("org.people");
  const { id, contractId } = await params;
  const opened = await openContractPdf(access, id, contractId);
  if (opened.ok) return NextResponse.redirect(opened.url);
  if (opened.missing) return new NextResponse("Not found", { status: 404 });
  return new NextResponse("The contract could not be opened. Try again in a minute.", { status: 503 });
}
