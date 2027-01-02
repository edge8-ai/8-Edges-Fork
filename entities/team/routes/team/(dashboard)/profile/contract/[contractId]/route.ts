import { NextResponse } from "next/server";
import { requirePermission } from "@/kernel/identity/access-request";
import { requireTeamMember } from "@/kernel/identity/team-auth";
import { openOwnContractPdf } from "@/entities/org";

// Opens one of the actor's OWN signed contracts (T1.110) by redirecting to a
// one-minute signed URL. Self-scoped: whose contract it is comes from the
// sign-in, so another person's contract id is a 404 like one that never was. A
// read that failed answers 503, so nobody is told their contract does not exist.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ contractId: string }> },
) {
  await requirePermission("surface.team");
  const actor = await requireTeamMember();
  const opened = await openOwnContractPdf(actor, (await params).contractId);
  if (opened.ok) return NextResponse.redirect(opened.url);
  if (opened.missing) return new NextResponse("Not found", { status: 404 });
  return new NextResponse("Your contract could not be opened. Try again in a minute.", { status: 503 });
}
