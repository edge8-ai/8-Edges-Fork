// What the summariser is shown to draft a FAST goal (T2.134), beside the recap
// context: the client's recent status reports for the companies the person is
// assigned to, and the person's current goals with their ids, so a draft that
// updates one can name it.
//
// Kept apart from recapContext (./ai-context), whose membership the recap test
// pins: the draft is a second question asked in the same call, and its reads
// can fail without the recap failing. Each read that fails says so in the block
// the model sees, or, for the goals, turns the draft off for this run.
import { companyOs } from "@/kernel/data/supabase";
import { readOr } from "@/kernel/data/read";
import { getAssignmentsForTeamMember } from "@/entities/contacts";
import { statusReportsForCoaching } from "@/entities/client-programs";
import { COACHING_SUMMARY_PROMPT } from "./ai.prompt";
import type { CurrentGoal } from "./goal-draft";

export type GoalDraftContext = {
  /** The status reports block for the prompt, or the line that says why there is none. */
  statusReports: string;
  /** The person's current goals, or null when they could not be read: then no draft is written. */
  currentGoals: CurrentGoal[] | null;
};

async function loadCurrentGoals(profileId: string): Promise<CurrentGoal[] | null> {
  const res = await companyOs
    .from("goals")
    .select("id, title")
    .eq("coaching_profile_id", profileId)
    .in("status", ["active", "draft"]);
  // A wrong empty list would let a draft "add" a goal the person already has,
  // or miss the one it updates, so an unreadable list turns the draft off.
  if (res.error) {
    console.error("[read] coaching goal-draft goals", res.error.message);
    return null;
  }
  return (res.data ?? []) as CurrentGoal[];
}

async function loadStatusReports(profileId: string): Promise<string> {
  const { noClient, noReports, unreadable } = COACHING_SUMMARY_PROMPT.parts;
  try {
    const profile = readOr(
      await companyOs.from("coaching_profiles").select("team_member_id").eq("id", profileId).maybeSingle(),
      "coaching goal-draft profile",
      null,
    ) as { team_member_id: string | null } | null;
    if (!profile?.team_member_id) return noClient;
    const companies = (await getAssignmentsForTeamMember(profile.team_member_id)).map((a) => ({ id: a.company_id, name: a.company_name }));
    if (companies.length === 0) return noClient;
    const block = await statusReportsForCoaching(companies);
    return block || noReports;
  } catch (err) {
    console.error("[coaching-ai] status reports for the goal draft", err instanceof Error ? err.message : err);
    return unreadable;
  }
}

export async function goalDraftContext(profileId: string): Promise<GoalDraftContext> {
  const [statusReports, currentGoals] = await Promise.all([loadStatusReports(profileId), loadCurrentGoals(profileId)]);
  return { statusReports, currentGoals };
}
