import type { Metadata } from "next";
import { requireJoinLink } from "@/entities/company-os/lib/join";
import { JOIN_PAGE_TITLE } from "@/entities/company-os/lib/join-plan";
import { JoinFinishToken, readJoinClaim } from "@/entities/company-os/lib/join-signed";
import { JoinCard } from "./JoinCard";

// /team/join/[token] (I2.299.4): where a join link opens. It sits in the team
// surface's un-gated (auth) group and on the session-less list, because whoever
// opens it has no login yet. Its guard is the link's token (ADR 0038), as for
// the two actions it posts to: an unknown, revoked, expired or used-up link
// shows the one refusal and nothing else. With ?finish=<sealed token> (the link
// in the email the form sends) it shows the finishing card instead, once the
// token is believed; opening that address makes nothing, so a mail scanner that
// fetches it spends nothing. Only the button does.
export const metadata: Metadata = {
  title: JOIN_PAGE_TITLE,
  robots: { index: false, follow: false },
};

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ finish?: string | string[] }>;
}) {
  const { token } = await params;
  // The guard (ADR 0038): nothing is read before the link is believed.
  const gate = await requireJoinLink(token);
  if (!gate.ok) return <JoinCard token="" initial={{ screen: "refused" }} />;
  const { finish } = await searchParams;
  if (finish === undefined) return <JoinCard token={token} initial={{ screen: "form", domains: gate.link.allowedDomains }} />;

  // Parsed with the Finish action's own schema, so the card never offers a
  // button the action would refuse. Not a token, tampered, expired, or sealed
  // for another link: the same refusal as the link's own.
  const parsed = JoinFinishToken.safeParse(finish);
  const claim = parsed.success ? await readJoinClaim(parsed.data) : null;
  if (!parsed.success || !claim || claim.linkId !== gate.link.id) return <JoinCard token="" initial={{ screen: "refused" }} />;
  return <JoinCard token={token} initial={{ screen: "finish", sealed: parsed.data, email: claim.email, fullName: claim.fullName }} />;
}
