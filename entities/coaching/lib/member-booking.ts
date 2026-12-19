// The member's half of booking a 1-1, as one command with two doors (I1.99):
// the My Coaching form (./my-actions.ts, which resolves the actor from the
// cookie session after its guard) and the Edge8 connector (entities/mcp, which
// resolves it from the bearer token and hands only the tools whose permission
// the person holds). Each door passes the actor it resolved; nothing here reads
// a cookie, a token or an id from the caller, so the profile written is always
// the actor's own.
//
// The rules are coaching's and live once: what naming a day does is
// proposalOutcome's (./data/proposals.ts), what a day may be is cadence.ts's,
// what a talking point may be is the writer's own. The previews let the
// connector show the person what will happen before it writes anything.
import { z } from "zod";
import { saigonToday } from "@/kernel/config/dates";
import { ReadFailure } from "@/kernel/data/read";
import type { TeamActor } from "@/kernel/identity/team-auth";
import type { Result } from "@/kernel/data/result";
import { describeDay, validateProposedDate } from "./cadence";
import { readMyBooking, type MyBookingState } from "./data/my-booking";
import { proposalOutcome, proposeMyDate } from "./data/proposals";
import { myAddTalkingPoint, validTalkingPoint } from "./data/talking-points";
import { refreshBothLists, refreshMember } from "./revalidate";
import { parseInput, zDay, zText } from "./schemas";

const NOT_IN_CYCLE = "You are not in a coaching cycle.";
const COULD_NOT_LOAD = "Could not load your 1-1s. Try again.";

/** What naming a day does now: book the first 1-1, propose the next, or ask to move the booked one. */
export type OwnOneOnOneStep = "book" | "propose" | "move";

export function ownOneOnOneStep(s: { hasMet: boolean; bookedOn: string | null }): OwnOneOnOneStep {
  if (proposalOutcome({ hasMet: s.hasMet, hasBooking: s.bookedOn !== null }) === "confirmed") return "book";
  return s.bookedOn ? "move" : "propose";
}

type Plan = { ok: true; step: OwnOneOnOneStep; day: string } | { ok: false; error: string };

/**
 * The day a member's request lands on, and what it does, or why it cannot be
 * made. Pure, so the whole rule reads as one table in its test.
 *
 * While the member's own proposal waits for an answer the form shows only the
 * line saying so (ProposeDate.tsx), because a second proposal would only race
 * the first; the command refuses one for the same reason, so a door without
 * that form cannot send it either.
 */
export function planOwnOneOnOne(state: MyBookingState | null, dateISO: string | null, today: string): Plan {
  if (!state) return { ok: false, error: NOT_IN_CYCLE };
  if (state.proposedOn) {
    return {
      ok: false,
      error: `${state.coachName ?? "Your coach"} has not answered your proposal for ${describeDay(state.proposedOn)} yet. Wait for their answer before proposing another day.`,
    };
  }
  const step = ownOneOnOneStep(state);
  const day = dateISO ?? state.suggestedOn;
  if (!day) {
    if (step === "move" && state.bookedOn) {
      return { ok: false, error: `Name the day to move your 1-1 on ${describeDay(state.bookedOn)} to.` };
    }
    return { ok: false, error: step === "book" ? "Name the day for your first 1-1." : "Name a day for your next 1-1." };
  }
  const valid = validateProposedDate(day, today);
  if (!valid.ok) return valid;
  return { ok: true, step, day };
}

async function readOrFail(actor: TeamActor, today: string): Promise<{ ok: true; state: MyBookingState | null } | { ok: false; error: string }> {
  try {
    return { ok: true, state: await readMyBooking(actor, today) };
  } catch (e) {
    if (!(e instanceof ReadFailure)) throw e;
    console.error("[coaching/member-booking]", e.message);
    return { ok: false, error: COULD_NOT_LOAD };
  }
}

export type OwnOneOnOnePreview =
  | {
      ok: true;
      step: OwnOneOnOneStep;
      day: string;
      dayLabel: string;
      coachName: string | null;
      bookedOn: string | null;
      bookedLabel: string | null;
    }
  | { ok: false; error: string };

/** What proposing `dateISO` (or, with none, the rhythm's day) would do. Writes nothing. */
export async function previewOwnOneOnOneDate(actor: TeamActor, dateISO: string | null, today = saigonToday()): Promise<OwnOneOnOnePreview> {
  const read = await readOrFail(actor, today);
  if (!read.ok) return read;
  const plan = planOwnOneOnOne(read.state, dateISO, today);
  if (!plan.ok) return plan;
  const state = read.state as MyBookingState;
  return {
    ok: true,
    step: plan.step,
    day: plan.day,
    dayLabel: describeDay(plan.day),
    coachName: state.coachName,
    bookedOn: state.bookedOn,
    bookedLabel: state.bookedOn ? describeDay(state.bookedOn) : null,
  };
}

const DaySchema = z.object({ dateISO: zDay });

/** Books, proposes or asks to move the actor's next 1-1 on `dateISO`; the coach gets a line either way. */
export async function proposeOwnOneOnOneDate(
  actor: TeamActor,
  dateISO: string,
  today = saigonToday(),
): Promise<{ ok: true; step: OwnOneOnOneStep } | { ok: false; error: string }> {
  const p = parseInput(DaySchema, { dateISO });
  if (!p.ok) return p;
  const read = await readOrFail(actor, today);
  if (!read.ok) return read;
  const plan = planOwnOneOnOne(read.state, p.data.dateISO, today);
  if (!plan.ok) return plan;
  const res = await proposeMyDate(actor, plan.day);
  if (!res.ok) return res;
  // The coach's roster shows the proposal and the member's page the new state.
  refreshBothLists();
  return { ok: true, step: plan.step };
}

export type OwnTalkingPointPreview =
  | { ok: true; body: string; coachName: string | null; bookedOn: string | null; bookedLabel: string | null }
  | { ok: false; error: string };

/** The talking point as it would be saved on the actor's agenda. Writes nothing. */
export async function previewOwnTalkingPoint(actor: TeamActor, body: string, today = saigonToday()): Promise<OwnTalkingPointPreview> {
  const valid = validTalkingPoint(body);
  if (!valid.ok) return valid;
  const read = await readOrFail(actor, today);
  if (!read.ok) return read;
  if (!read.state) return { ok: false, error: NOT_IN_CYCLE };
  const { coachName, bookedOn } = read.state;
  return { ok: true, body: body.trim(), coachName, bookedOn, bookedLabel: bookedOn ? describeDay(bookedOn) : null };
}

const BodySchema = z.object({ body: zText(2_000, "Write something first.") });

/** Adds a talking point to the actor's own 1-1 agenda, which their coach reads. */
export async function addOwnTalkingPoint(actor: TeamActor, body: string): Promise<Result> {
  const p = parseInput(BodySchema, { body });
  if (!p.ok) return p;
  const res = await myAddTalkingPoint(actor, p.data.body);
  if (res.ok) refreshMember();
  return res;
}
