import { companyOs } from "@/kernel/data/supabase";
import { ReadFailure } from "@/kernel/data/read";
import type { TeamActor } from "@/kernel/identity/team-auth";
import { one } from "@/kernel/config/embedded";
import { NAME_COLUMNS, personName } from "@/kernel/config/people-name";
import { openProposal } from "../cadence";
import type { PersonEmbed } from "./rows";
import { loadSchedules } from "./one-on-one-schedule";

// The member's own 1-1 booking state, member tier: what the booking command
// (../member-booking.ts) needs to say what naming a day will do. The profile is
// always the actor's own, found by their team member id, never by an id from
// the caller. Unlike the My Coaching page's wider read, a failed read here
// throws: a preview that said "you are not in a coaching cycle" because the
// database hiccuped would tell the member something false.

export type MyBookingState = {
  profileId: string;
  // Null when nobody coaches this profile yet.
  coachName: string | null;
  // The next booked 1-1's day, from the 1-1 schedule (ADR-0010).
  bookedOn: string | null;
  // A day this member proposed that their coach has not answered yet (K.32).
  proposedOn: string | null;
  // The day that keeps the pair's rhythm when nothing is booked.
  suggestedOn: string | null;
  // Whether the pair has held a 1-1.
  hasMet: boolean;
};

export async function readMyBooking(actor: TeamActor, today: string): Promise<MyBookingState | null> {
  const { data, error } = await companyOs
    .from("coaching_profiles")
    .select("id, coach_id, cadence_days, one_on_ones_paused_at, proposed_one_on_one_on")
    .eq("team_member_id", actor.teamMemberId)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new ReadFailure("[coaching/my-booking] coaching_profiles", error.message);
  if (!data) return null;
  const p = data as {
    id: string;
    coach_id: string | null;
    cadence_days: number | null;
    one_on_ones_paused_at: string | null;
    proposed_one_on_one_on: string | null;
  };

  let coachName: string | null = null;
  if (p.coach_id) {
    const coach = await companyOs
      .from("team_members")
      .select(`people:people!person_id(${NAME_COLUMNS})`)
      .eq("id", p.coach_id)
      .maybeSingle();
    if (coach.error) throw new ReadFailure("[coaching/my-booking] team_members", coach.error.message);
    const person = one(
      ((coach.data as unknown as { people?: PersonEmbed | PersonEmbed[] | null } | null)?.people ?? null),
    );
    coachName = personName(person, null);
  }

  const schedule = (
    await loadSchedules(
      [{ id: p.id, teamMemberId: actor.teamMemberId, cadenceDays: p.cadence_days, paused: Boolean(p.one_on_ones_paused_at) }],
      today,
    )
  ).get(p.id);

  return {
    profileId: p.id,
    coachName,
    bookedOn: schedule?.booked?.day ?? null,
    // A passed proposal is gone on both sides (openProposal, K.79).
    proposedOn: openProposal(p.proposed_one_on_one_on, today),
    suggestedOn: schedule?.suggested ?? null,
    hasMet: schedule?.hasMet ?? false,
  };
}
