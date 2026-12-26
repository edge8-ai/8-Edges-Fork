import { requirePermission } from "@/kernel/identity/access-request";
import { PageHead } from "@/kernel/ui/PageHead";
import { getAllCycleRows, getOnboardingTasks, taskCategoryLabel, getDay8Scores, cycleDay, saigonToday, addDays, backfillJourneys } from "@/entities/onboarding";
import { hiringOutcomes } from "@/entities/onboarding/lib/outcomes";
import { getProbationRows } from "@/entities/org";
import { LEAVER_STATUSES } from "@/kernel/identity/team-statuses";
import { AtsSectionHead } from "@/kernel/ui/talent";
import { DecisionsDue, HiresOverview, ProbationExits, turnoutSentence, type DecisionDue } from "@/entities/onboarding/ui/OnboardingInsights";
import { OnboardingCycleBoard, type BoardCard } from "@/entities/onboarding";
import {
  adminSetOnboardingPlanLink,
  adminUploadOnboardingPlan,
  adminMoveOnboardingStage,
  adminToggleDay1Task,
  adminSetOnboardingStartDate,
  adminSetTerminationNote,
} from "./actions";

export const metadata = {
  title: "Onboarding",
  description: "Every employee inside their first 180 days, across all managers.",
};

// Talent → Onboarding: the company-wide Onboarding Cycle board. Same board as
// the manager view at /team/onboarding, but admin-gated and unscoped — every
// journey, every manager. Loading the page also backfills journeys, so anyone
// under 180 days who is missing a card gets one on the spot.
export default async function AdminOnboardingPage() {
  // The page's declared permission (ADR 0013).
  const access = await requirePermission("onboarding.manage");
  // Probation rows and exit reasons belong to the team's records, which is
  // org.people. The reader below is told who is asking and builds those rows
  // only for a holder (outcomes.test.ts).
  const seesPeople = access.may("org.people");

  await backfillJourneys();
  const today = saigonToday();
  const all = await getAllCycleRows();
  // The board is who is still here. A person who has left keeps their
  // onboarding record, and is listed under "Lost in probation" when that is
  // where they left: until 11 Nov 2026 they stayed on the board as in progress.
  const rows = all.filter((r) => !(LEAVER_STATUSES as readonly (string | null)[]).includes(r.member.status));
  const [tasks, scores, outcomes, probation] = await Promise.all([
    getOnboardingTasks(rows.map((r) => r.team_member_id)),
    getDay8Scores(all.map((r) => r.day8_response_id ?? "").filter(Boolean)),
    hiringOutcomes(today, { people: seesPeople }),
    seesPeople ? getProbationRows(today) : Promise.resolve([]),
  ]);

  const rowOf = new Map(all.map((r) => [r.team_member_id, r]));
  const decisions: DecisionDue[] = probation
    .map((p) => {
      const r = rowOf.get(p.teamMemberId);
      return {
        teamMemberId: p.teamMemberId,
        name: p.name,
        position: p.position,
        managerName: p.managerName,
        endsOn: p.endsOn,
        daysLeft: p.daysLeft,
        decision: r?.decision ?? null,
        day8Answered: Boolean(r?.day8_response_id),
        day8Score: r?.day8_response_id ? scores.get(r.day8_response_id) ?? null : null,
      };
    })
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));

  const tasksByMember = new Map<string, { id: string; title: string; done: boolean; group: string }[]>();
  for (const t of tasks) {
    const arr = tasksByMember.get(t.teamMemberId) ?? [];
    arr.push({ id: t.id, title: t.title, done: t.status === "done", group: taskCategoryLabel(t.category) });
    tasksByMember.set(t.teamMemberId, arr);
  }

  const cards: BoardCard[] = rows.map((r) => {
    const start = r.member.startDate;
    return {
      id: r.id,
      // The stored stage is authoritative: humans move it, the cron only
      // advances it forward with the clock.
      columnId: r.stage === "complete" ? "day_180" : r.stage,
      complete: r.stage === "complete",
      name: r.member.name,
      avatarUrl: r.member.avatarUrl,
      positionTitle: r.member.positionTitle,
      startDate: start,
      dayNumber: start ? cycleDay(start, today) : null,
      probationEndsOn: r.member.probationEndsOn ?? (start ? addDays(start, 59) : null),
      contractStartDate: r.member.contractStartDate,
      planUrl: r.plan_url,
      planHasFile: Boolean(r.plan_path),
      planAddedAt: r.plan_uploaded_at,
      day8SurveySentAt: r.day8_survey_sent_at,
      day8Score: r.day8_response_id ? scores.get(r.day8_response_id) ?? null : null,
      day45EmailSentAt: r.day45_email_sent_at,
      decision: r.decision,
      decisionAt: r.decision_at,
      promotedAt: r.day60_promoted_at,
      day180SentAt: r.day180_email_sent_at,
      tasks: tasksByMember.get(r.team_member_id) ?? [],
    };
  });

  // The leavers' rows go to ProbationExits alone, never along with the counts.
  const { exits, ...counts } = outcomes;
  return (
    <div className="ats">
      <PageHead eyebrow="Talent · Onboarding" title={turnoutSentence(counts)} sub="The last 12 months of hires." />
      <HiresOverview outcomes={counts} year={today.slice(0, 4)} />

      {seesPeople && <DecisionsDue rows={decisions} />}

      {cards.length === 0 ? (
        <div className="admin-empty">
          Nobody is inside their first 180 days right now. New hires appear here automatically.
        </div>
      ) : (
        <section className="admin-card admin-section-card" aria-label="The onboarding board">
          <AtsSectionHead k="Still here" title="Where each new hire is" />
          <OnboardingCycleBoard
            cards={cards}
            actions={{
              setPlanLink: adminSetOnboardingPlanLink,
              uploadPlan: adminUploadOnboardingPlan,
              setStage: adminMoveOnboardingStage,
              toggleTask: adminToggleDay1Task,
              setStartDate: adminSetOnboardingStartDate,
            }}
            planHrefBase="/admin/talent/onboarding/plan"
          />
        </section>
      )}

      {seesPeople && <ProbationExits exits={exits} hires={counts.hires} onSaveNote={adminSetTerminationNote} />}
    </div>
  );
}
