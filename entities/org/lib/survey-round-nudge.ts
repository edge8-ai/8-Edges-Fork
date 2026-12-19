import { companyOs } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import { businessDate } from "@/kernel/config/dates";
import { publish } from "@/kernel/events";
import { currentTeamPersonIds } from "@/kernel/identity/team-people";
import { currentRound, surveyRounds } from "./survey-rounds";
import { roundRemindersDue, scheduleMonths, SCHEDULED_CATEGORIES, type ScheduledSurvey } from "./survey-schedule";

// The daily half of a survey's schedule (T1.104.5): run by the review routine
// (crons/performance-reviews), it reads the scheduled employee and client surveys and
// publishes survey.round.due for each reminder due today. The Inbox keys the
// line on the survey and the date, so a week of runs writes it once.

type SurveyRow = { id: string; name: string; metadata: unknown };

/**
 * Reads the published employee and client surveys that carry a schedule, and tells each
 * person whose reminder is due. Returns how many were due. A failed read
 * throws, which the daily routine records as a failed run, not a quiet day.
 */
export async function nudgeSurveyRounds(todayISO: string, opts: { dryRun?: boolean } = {}): Promise<number> {
  const rows = mustRows(
    await companyOs
      .from("surveys")
      .select("id, name, metadata")
      .in("category", SCHEDULED_CATEGORIES)
      .eq("status", "published")
      .is("archived_at", null),
    "[org/surveys] scheduled surveys",
  ) as SurveyRow[];

  let latest: { at: string; by: string } | null = null;
  const surveys: ScheduledSurvey[] = [];
  for (const r of rows) {
    const months = scheduleMonths(r.metadata);
    if (months.length === 0) continue;
    const rounds = surveyRounds(r.metadata);
    for (const round of rounds) if (round.startedBy && (!latest || round.startedAt > latest.at)) latest = { at: round.startedAt, by: round.startedBy };
    const last = currentRound(rounds);
    surveys.push({ id: r.id, name: r.name, months, lastRound: last ? { startedOn: businessDate(last.startedAt), startedBy: last.startedBy ?? null } : null });
  }
  if (surveys.length === 0) return 0;

  // Who would be told, before asking whether each is still on the team: the
  // reminder window is one week a half-year, so most days read nothing more.
  // "On the team" is the kernel's one definition (a current membership, not
  // archived), so a client contact or someone who has left is never told.
  const candidates = new Set([...surveys.map((s) => s.lastRound?.startedBy), latest?.by].filter((id): id is string => !!id));
  const owners = roundRemindersDue(surveys, latest?.by ?? null, candidates, todayISO).map((d) => d.ownerPersonId);
  const team = await currentTeamPersonIds(owners);

  const due = roundRemindersDue(surveys, latest?.by ?? null, team, todayISO);
  if (!opts.dryRun) {
    for (const d of due) {
      await publish("survey.round.due", { ...d, resultsPath: `/admin/operations/surveys/${d.surveyId}/results` });
    }
  }
  return due.length;
}
