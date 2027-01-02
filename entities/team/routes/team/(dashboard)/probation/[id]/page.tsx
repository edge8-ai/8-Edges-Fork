import { requirePermission } from "@/kernel/identity/access-request";
import Link from "next/link";
import { notFound } from "next/navigation";
import { mustRows } from "@/kernel/data/read";
import { teamMemberPositions, teamMemberProbationSubjectsWithEmail, teamMemberStatuses } from "@/kernel/data/team-members";
import { requireTeamMember } from "@/kernel/identity/team-auth";
import { PageHead } from "@/kernel/ui/PageHead";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate, humanize } from "@/kernel/ui/format";
import { canDecideProbation } from "./actions";
import { ProbationDecision } from "./ProbationDecision";
import { personName } from "@/kernel/config/people-name";
import { positionsByIds } from "@/entities/org";

export const metadata = {
  title: "Probation decision",
  description: "Record a probation decision.",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// /team/probation/[id] — the auth-gated home for a manager's probation
// decision, replacing the old public probation-45 survey. Only the subject's
// manager, an admin, or the talent director may load it. The manager arrives
// here from the onboarding-cycle reminder email.
export default async function ProbationDecisionPage(props: { params: Promise<{ id: string }> }) {
  // The page's declared permission (ADR 0013).
  await requirePermission("team.performance");
  const params = await props.params;
  if (!UUID_RE.test(params.id)) notFound();
  const actor = await requireTeamMember();

  // A failed read is the error page: "not found" would tell a manager there is
  // no probation to decide.
  const subject = (await teamMemberProbationSubjectsWithEmail([params.id])).get(params.id);
  if (!subject) notFound();

  const allowed = await canDecideProbation(actor, subject.manager_id);
  if (!allowed) notFound();

  const name = personName(subject.people, "Team member");
  const [statuses, positions] = await Promise.all([teamMemberStatuses([params.id]), teamMemberPositions([params.id])]);
  const positionId = positions.get(params.id)?.position_id;
  const [position] = positionId ? mustRows(await positionsByIds([positionId]), "[team/probation] position") : [];
  const stage = subject.employment_stage;
  const onProbation = stage === "probation" || statuses.get(params.id)?.status === "pre_start";

  return (
    <>
      <PageHead
        eyebrow={<Link href="/team">← Team</Link>}
        title={`Probation decision: ${name}`}
        sub={[position?.title, subject.probation_ends_on ? `Probation ends ${formatDate(subject.probation_ends_on)}` : null]
          .filter(Boolean)
          .join(" · ")}
      />

      {!onProbation ? (
        <div className="admin-card u-p-4">
          <p className="u-m-0">
            {name} is no longer on probation
            {stage ? (
              <>
                {" "}
                (<Badge>{humanize(stage)}</Badge>)
              </>
            ) : null}
            . No decision is needed.
          </p>
        </div>
      ) : (
        <div className="admin-card u-p-4 u-max-form">
          <div className="admin-card-title">Record your decision</div>
          <p className="admin-hint u-mt-0">
            One decision, applied immediately. An extension moves the dates; a full-time offer promotes them when
            probation ends.
          </p>
          <ProbationDecision subjectId={subject.id} subjectName={name} />
        </div>
      )}
    </>
  );
}
