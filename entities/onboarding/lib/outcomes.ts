// What the Onboarding screen says about how new hires are doing: who left
// before probation ended and how many stayed. The board shows where each
// person is; these are the outcomes it could not show (two people who had left
// were still drawn on it as in progress, 11 Nov 2026). Every read made in this
// file raises on failure, so a failed read cannot show as "nobody left".
//
// Contractors are not hires here: they have no probation to pass or fail, so
// counting one who left made the loss rate read worse than it was (18 Dec 2026).
//
// Someone who left is alumni or terminated (the kernel's LEAVER_STATUSES). Until
// 22 Dec 2026 only alumni counted here, so a person the company let go was
// missing from the year's leavers, and in probation counted as having stayed.
//
// Names and exit reasons are the team's records (org.people). The function
// takes the reader and returns counts only to one who does not hold it: the
// person-level rows are never built for them, so nothing downstream can show
// or serialize them by mistake. outcomes.test.ts pins it.
// This module is not on the entity's door for the same reason: it reads with
// the service role and has one caller, the admin Onboarding page.
import { companyOs } from "@/kernel/data/supabase";
import { mustCount, mustRows } from "@/kernel/data/read";
import { one } from "@/kernel/config/embedded";
import { addDays, diffDays } from "@/kernel/config/dates";
import { NAME_COLUMNS, personName, type NamedPerson } from "@/kernel/config/people-name";
import { LEAVER_STATUSES } from "@/kernel/identity/team-statuses";

/** Who is asking: whether they hold the team's records (org.people). */
export type OutcomesReader = { people: boolean };

// Probation runs sixty days from the start date when the record names no end.
const PROBATION_DAYS = 59;
const ON_PROBATION = ["active", "pre_start", "on_leave"];

export type ProbationExit = {
  teamMemberId: string;
  name: string;
  endDate: string | null;
  /** The day of their employment they left on, counting the start date as day 1. */
  dayLeft: number | null;
  /** The stored code; leavingReasonLabel (kernel/identity) puts it into words. */
  reason: string | null;
  /** Talent's comment on why they left, beside the reason code. */
  note: string | null;
  hadPlan: boolean;
  /** False when they never had an onboarding record at all. */
  hadRecord: boolean;
};

export type HiringOutcomes = {
  /** Every employee who started in the twelve months to today; contractors are left out. */
  hires: number;
  onProbation: number;
  /** Started in the window, no longer on probation, still counted as having stayed past it. */
  stayed: number;
  /** How many of the hires left before probation ended. */
  lost: number;
  /** Who they were: empty for a reader without the team's records. */
  exits: ProbationExit[];
  /** Everyone whose recorded last day falls in this calendar year, whenever they started. */
  leftThisYear: number;
};

type Tm = {
  id: string;
  status: string;
  employment_stage: string | null;
  start_date: string | null;
  end_date: string | null;
  probation_ends_on: string | null;
  termination_reason: string | null;
  termination_note: string | null;
  people: NamedPerson | NamedPerson[] | null;
};

/** Left while still on probation: marked so, or with a last day inside the probation window. */
function leftInProbation(t: Tm): boolean {
  if (!(LEAVER_STATUSES as readonly string[]).includes(t.status)) return false;
  if (t.employment_stage === "probation") return true;
  if (!t.end_date || !t.start_date) return false;
  return t.end_date <= (t.probation_ends_on ?? addDays(t.start_date, PROBATION_DAYS));
}

export async function hiringOutcomes(todayISO: string, reader: OutcomesReader): Promise<HiringOutcomes> {
  const since = addDays(todayISO, -365);
  const [hiresRes, leftRes] = await Promise.all([
    companyOs
      .from("team_members")
      .select(`id, status, employment_stage, start_date, end_date, probation_ends_on, termination_reason, termination_note, people:people!person_id(${NAME_COLUMNS})`)
      .gte("start_date", since)
      .neq("employment_type", "contract")
      .order("end_date", { ascending: false }),
    companyOs.from("team_members").select("id", { count: "exact", head: true }).in("status", LEAVER_STATUSES).gte("end_date", `${todayISO.slice(0, 4)}-01-01`),
  ]);
  const hires = mustRows(hiresRes, "[onboarding/outcomes] hires of the last twelve months") as unknown as Tm[];
  const leftThisYear = mustCount(leftRes, "[onboarding/outcomes] leavers this year");

  const gone = hires.filter(leftInProbation);
  const onProbation = hires.filter((t) => t.employment_stage === "probation" && ON_PROBATION.includes(t.status)).length;

  const counts = { hires: hires.length, onProbation, stayed: hires.length - onProbation - gone.length, lost: gone.length, leftThisYear };
  if (!reader.people) return { ...counts, exits: [] };

  const plans = gone.length
    ? (mustRows(
        await companyOs.from("onboarding_plans").select("team_member_id, plan_url, plan_path").in("team_member_id", gone.map((t) => t.id)),
        "[onboarding/outcomes] the leavers' onboarding records",
      ) as { team_member_id: string; plan_url: string | null; plan_path: string | null }[])
    : [];
  const planOf = new Map(plans.map((p) => [p.team_member_id, p]));

  const exits: ProbationExit[] = gone.map((t) => {
    const plan = planOf.get(t.id);
    return {
      teamMemberId: t.id,
      name: personName(one(t.people), "Unnamed"),
      endDate: t.end_date,
      dayLeft: t.start_date && t.end_date ? diffDays(t.start_date, t.end_date) + 1 : null,
      reason: t.termination_reason,
      note: t.termination_note ?? null,
      hadPlan: Boolean(plan?.plan_url || plan?.plan_path),
      hadRecord: Boolean(plan),
    };
  });

  return { ...counts, exits };
}
