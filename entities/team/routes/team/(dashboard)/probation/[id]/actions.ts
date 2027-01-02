"use server";

import { revalidatePath } from "next/cache";
import { peopleEmails } from "@/kernel/data/people";
import { orError } from "@/kernel/data/read";
import { teamMemberManagers } from "@/kernel/data/team-members";
import { requirePermission } from "@/kernel/identity/access-request";
import { requireTeamMember } from "@/kernel/identity/team-auth";
import {
  applyProbationDecision,
  DECISION_BY_CHOICE,
  TALENT_DIRECTOR_EMAIL,
} from "@/entities/onboarding";
import { getOwnEmail } from "@/entities/team/lib/own-email";

// Record a probation decision from the auth-gated /team/probation page. This
// replaces the old public probation-45 survey: authorization happens here (the
// actor must be the subject's manager, an admin, or the talent director), so
// applyProbationDecision just applies it. The choice string must be one of
// DECISION_BY_CHOICE's keys.
export type DecisionResult = { ok: true; message: string } | { ok: false; error: string };

// Whether `actor` may decide `subjectTeamMemberId`'s probation. Shared by the
// page (to render) and this action (to authorize the write).
export async function canDecideProbation(
  actor: { teamMemberId: string; personId: string; isAdmin: boolean },
  subjectManagerId: string | null,
): Promise<boolean> {
  if (actor.isAdmin) return true;
  if (subjectManagerId && subjectManagerId === actor.teamMemberId) return true;
  // Talent director (by email on the actor's person row).
  // A failed read says no, so nobody decides a probation because of it.
  return ((await getOwnEmail(actor)) ?? "").toLowerCase() === TALENT_DIRECTOR_EMAIL;
}

export async function recordProbationDecisionAction(
  subjectTeamMemberId: string,
  choice: string,
): Promise<DecisionResult> {
  await requirePermission("surface.team");
  const actor = await requireTeamMember();
  const decision = DECISION_BY_CHOICE[choice];
  if (!decision) return { ok: false, error: "Unknown decision." };

  const managers = await orError(teamMemberManagers([subjectTeamMemberId]));
  if (managers.error) {
    console.error("[team/probation] team_members", managers.error);
    return { ok: false, error: "Could not record the decision. Try again." };
  }
  const subject = managers.data.get(subjectTeamMemberId);
  if (!subject) return { ok: false, error: "Team member not found." };
  if (!(await canDecideProbation(actor, subject.manager_id)))
    return { ok: false, error: "You are not authorized to decide this probation." };

  // The address is recorded as who decided, so a failed read stops the decision
  // rather than recording it as nobody's.
  const emails = await orError(peopleEmails([actor.personId]));
  if (emails.error) {
    console.error("[team/probation] people", emails.error);
    return { ok: false, error: "Could not record the decision. Try again." };
  }
  const actorEmail = emails.data.get(actor.personId)?.email ?? "";

  const res = await applyProbationDecision({
    subjectTeamMemberId,
    decision,
    decidedByTmId: actor.teamMemberId,
    actorEmail,
  });
  if (!res.ok) return res;

  revalidatePath(`/team/probation/${subjectTeamMemberId}`);
  const label =
    decision === "offer_full_time"
      ? "Offered full time. They are promoted when probation ends."
      : decision === "extend_probation_30"
        ? "Probation extended 30 days. Dates moved automatically."
        : "Termination recorded. The talent director has been notified to run offboarding.";
  return { ok: true, message: label };
}
