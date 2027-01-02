// The member's half of booking a 1-1, as the one command the My Coaching form
// and the Edge8 connector both run (I1.99). The promises under test:
//   - what naming a day does is the schedule's call: a first 1-1 is booked, the
//     next one is proposed, a booked one is asked to move (K.32, A.31);
//   - with no day named, the day that keeps the rhythm is offered (ADR-0010);
//   - while the member's own proposal waits for an answer, a second one is
//     refused, as the form never offers one;
//   - the day obeys cadence.ts (a weekday, not past), and a failed read is an
//     error, never "you are not in a coaching cycle";
//   - a write refreshes the pages the web action refreshed, and nothing else.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";

const m = vi.hoisted(() => ({
  readMyBooking: vi.fn(),
  proposeMyDate: vi.fn(),
  myAddTalkingPoint: vi.fn(),
  refreshBothLists: vi.fn(),
  refreshMember: vi.fn(),
}));

vi.mock("./data/my-booking", () => ({ readMyBooking: m.readMyBooking }));
// The real auto-confirm rule, so the step table below is coaching's own.
vi.mock("./data/proposals", async () => {
  const real = await vi.importActual<typeof import("./data/proposals")>("./data/proposals");
  return { proposalOutcome: real.proposalOutcome, proposeMyDate: m.proposeMyDate };
});
vi.mock("./data/talking-points", async () => {
  const real = await vi.importActual<typeof import("./data/talking-points")>("./data/talking-points");
  return { validTalkingPoint: real.validTalkingPoint, myAddTalkingPoint: m.myAddTalkingPoint };
});
vi.mock("./revalidate", () => ({ refreshBothLists: m.refreshBothLists, refreshMember: m.refreshMember }));

const {
  addOwnTalkingPoint,
  ownOneOnOneStep,
  planOwnOneOnOne,
  previewOwnOneOnOneDate,
  previewOwnTalkingPoint,
  proposeOwnOneOnOneDate,
} = await import("./member-booking");

const ACTOR = { teamMemberId: "tm-ana", personId: "person-ana", displayName: "Ana" } as never;
// Wednesday 9 Dec 2026.
const TODAY = "2026-12-09";
const STATE = {
  profileId: "profile-ana",
  coachName: "Khanh",
  bookedOn: null,
  proposedOn: null,
  suggestedOn: "2026-12-16",
  hasMet: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.readMyBooking.mockResolvedValue(STATE);
  m.proposeMyDate.mockResolvedValue({ ok: true });
  m.myAddTalkingPoint.mockResolvedValue({ ok: true });
});

describe("ownOneOnOneStep", () => {
  it("books a first 1-1, proposes the next, and asks to move a booked one", () => {
    expect(ownOneOnOneStep({ hasMet: false, bookedOn: null })).toBe("book");
    expect(ownOneOnOneStep({ hasMet: true, bookedOn: null })).toBe("propose");
    expect(ownOneOnOneStep({ hasMet: true, bookedOn: "2026-12-16" })).toBe("move");
    expect(ownOneOnOneStep({ hasMet: false, bookedOn: "2026-12-16" })).toBe("move");
  });
});

describe("planOwnOneOnOne", () => {
  it("offers the day that keeps the rhythm when no day is named", () => {
    expect(planOwnOneOnOne(STATE, null, TODAY)).toEqual({ ok: true, step: "propose", day: "2026-12-16" });
  });

  it("takes the day the member names over the rhythm day", () => {
    expect(planOwnOneOnOne(STATE, "2026-12-17", TODAY)).toEqual({ ok: true, step: "propose", day: "2026-12-17" });
  });

  it("asks for a day when there is no rhythm to offer: a first 1-1, or a move", () => {
    const first = planOwnOneOnOne({ ...STATE, hasMet: false, suggestedOn: null }, null, TODAY);
    expect(first).toEqual({ ok: false, error: "Name the day for your first 1-1." });
    const move = planOwnOneOnOne({ ...STATE, bookedOn: "2026-12-16", suggestedOn: null }, null, TODAY);
    expect(move).toEqual({ ok: false, error: "Name the day to move your 1-1 on Wednesday 16 Dec to." });
  });

  it("refuses a second proposal while the first waits for the coach", () => {
    const res = planOwnOneOnOne({ ...STATE, proposedOn: "2026-12-14" }, "2026-12-17", TODAY);
    expect(res).toEqual({
      ok: false,
      error: "Khanh has not answered your proposal for Monday 14 Dec yet. Wait for their answer before proposing another day.",
    });
  });

  it("keeps cadence.ts's rule for the day: a weekday that has not passed", () => {
    expect(planOwnOneOnOne(STATE, "2026-12-12", TODAY)).toEqual({ ok: false, error: "1-1s run Monday to Friday. Pick a weekday." });
    expect(planOwnOneOnOne(STATE, "2026-12-08", TODAY)).toEqual({ ok: false, error: "Pick a day that has not passed." });
    expect(planOwnOneOnOne(STATE, "2026-13-40", TODAY)).toEqual({ ok: false, error: "Pick a day first." });
  });

  it("tells someone with no coaching profile so", () => {
    expect(planOwnOneOnOne(null, "2026-12-16", TODAY)).toEqual({ ok: false, error: "You are not in a coaching cycle." });
  });
});

describe("previewOwnOneOnOneDate", () => {
  it("reads the actor's own booking and names the day, the coach and what will happen", async () => {
    const res = await previewOwnOneOnOneDate(ACTOR, null, TODAY);
    expect(m.readMyBooking).toHaveBeenCalledWith(ACTOR, TODAY);
    expect(res).toEqual({ ok: true, step: "propose", day: "2026-12-16", dayLabel: "Wednesday 16 Dec", coachName: "Khanh", bookedOn: null, bookedLabel: null });
  });

  it("answers a failed read with an error, not as if there were no coaching", async () => {
    m.readMyBooking.mockRejectedValue(new ReadFailure("[coaching/my-booking] coaching_profiles", "timeout"));
    expect(await previewOwnOneOnOneDate(ACTOR, null, TODAY)).toEqual({ ok: false, error: "Could not load your 1-1s. Try again." });
  });

  it("writes nothing", async () => {
    await previewOwnOneOnOneDate(ACTOR, "2026-12-17", TODAY);
    expect(m.proposeMyDate).not.toHaveBeenCalled();
    expect(m.refreshBothLists).not.toHaveBeenCalled();
  });
});

describe("proposeOwnOneOnOneDate", () => {
  it("runs coaching's own writer for the actor and refreshes both sides' lists", async () => {
    expect(await proposeOwnOneOnOneDate(ACTOR, "2026-12-17", TODAY)).toEqual({ ok: true, step: "propose" });
    expect(m.proposeMyDate).toHaveBeenCalledWith(ACTOR, "2026-12-17");
    expect(m.refreshBothLists).toHaveBeenCalledOnce();
  });

  it("refuses a day that is not a date before reading anything", async () => {
    const res = await proposeOwnOneOnOneDate(ACTOR, "next wednesday", TODAY);
    expect(res).toEqual({ ok: false, error: "dateISO: Give the day as YYYY-MM-DD." });
    expect(m.readMyBooking).not.toHaveBeenCalled();
  });

  it("writes nothing while the member's own proposal waits", async () => {
    m.readMyBooking.mockResolvedValue({ ...STATE, proposedOn: "2026-12-14" });
    const res = await proposeOwnOneOnOneDate(ACTOR, "2026-12-17", TODAY);
    expect(res.ok).toBe(false);
    expect(m.proposeMyDate).not.toHaveBeenCalled();
    expect(m.refreshBothLists).not.toHaveBeenCalled();
  });

  it("passes the writer's refusal through and refreshes nothing", async () => {
    m.proposeMyDate.mockResolvedValue({ ok: false, error: "Could not save." });
    expect(await proposeOwnOneOnOneDate(ACTOR, "2026-12-17", TODAY)).toEqual({ ok: false, error: "Could not save." });
    expect(m.refreshBothLists).not.toHaveBeenCalled();
  });
});

describe("previewOwnTalkingPoint", () => {
  it("returns the point as it will be saved, with the coach and the next 1-1", async () => {
    m.readMyBooking.mockResolvedValue({ ...STATE, bookedOn: "2026-12-16" });
    const res = await previewOwnTalkingPoint(ACTOR, "  How do I review a PR faster?  ", TODAY);
    expect(res).toEqual({
      ok: true,
      body: "How do I review a PR faster?",
      coachName: "Khanh",
      bookedOn: "2026-12-16",
      bookedLabel: "Wednesday 16 Dec",
    });
    expect(m.myAddTalkingPoint).not.toHaveBeenCalled();
  });

  it("keeps the writer's limits", async () => {
    expect(await previewOwnTalkingPoint(ACTOR, "   ", TODAY)).toEqual({ ok: false, error: "Write the talking point first." });
    expect(await previewOwnTalkingPoint(ACTOR, "x".repeat(501), TODAY)).toEqual({ ok: false, error: "Keep it under 500 characters." });
  });

  it("tells someone with no coaching profile so", async () => {
    m.readMyBooking.mockResolvedValue(null);
    expect(await previewOwnTalkingPoint(ACTOR, "A point", TODAY)).toEqual({ ok: false, error: "You are not in a coaching cycle." });
  });
});

describe("addOwnTalkingPoint", () => {
  it("runs coaching's own writer for the actor and refreshes the member's page", async () => {
    expect(await addOwnTalkingPoint(ACTOR, "A point")).toEqual({ ok: true });
    expect(m.myAddTalkingPoint).toHaveBeenCalledWith(ACTOR, "A point");
    expect(m.refreshMember).toHaveBeenCalledOnce();
  });

  it("refuses an empty point before writing", async () => {
    expect(await addOwnTalkingPoint(ACTOR, "")).toEqual({ ok: false, error: "body: Write something first." });
    expect(m.myAddTalkingPoint).not.toHaveBeenCalled();
  });
});
