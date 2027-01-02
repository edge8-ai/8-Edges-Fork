// The member's own booking state (I1.99): read by the actor's team member id
// alone, and a failed read raised rather than answered as "no coaching".
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";

const m = vi.hoisted(() => ({
  profile: { data: null as unknown, error: null as { message: string } | null },
  coach: { data: null as unknown, error: null as { message: string } | null },
  eqs: [] as [string, string, unknown][],
  loadSchedules: vi.fn(),
}));

vi.mock("@/kernel/data/supabase", () => {
  const query = (table: string) => {
    const q = {
      select: () => q,
      eq: (col: string, val: unknown) => {
        m.eqs.push([table, col, val]);
        return q;
      },
      in: (col: string, val: unknown) => {
        m.eqs.push([table, col, val]);
        return q;
      },
      order: () => q,
      // The profile is one row; the coach comes back in a page of rows.
      maybeSingle: async () => m.profile,
      range: async () => m.coach,
    };
    return q;
  };
  return { companyOs: { from: query } };
});
vi.mock("./one-on-one-schedule", () => ({ loadSchedules: m.loadSchedules }));

const { readMyBooking } = await import("./my-booking");

const ACTOR = { teamMemberId: "tm-ana" } as never;
const TODAY = "2026-12-09";

beforeEach(() => {
  m.eqs = [];
  m.profile = {
    data: { id: "profile-ana", coach_id: "tm-khanh", cadence_days: 14, one_on_ones_paused_at: null, proposed_one_on_one_on: "2026-12-14" },
    error: null,
  };
  m.coach = { data: [{ id: "tm-khanh", people: { display_name: "Khanh", preferred_name: null, full_name: null, email: null } }], error: null };
  m.loadSchedules.mockResolvedValue(
    new Map([["profile-ana", { booked: { day: "2026-12-16" }, awaiting: null, suggested: null, lastOn: "2026-12-02", hasMet: true }]]),
  );
});

describe("readMyBooking", () => {
  it("reads the actor's own active profile, its coach and its schedule", async () => {
    expect(await readMyBooking(ACTOR, TODAY)).toEqual({
      profileId: "profile-ana",
      coachName: "Khanh",
      bookedOn: "2026-12-16",
      proposedOn: "2026-12-14",
      suggestedOn: null,
      hasMet: true,
    });
    expect(m.eqs).toContainEqual(["coaching_profiles", "team_member_id", "tm-ana"]);
    expect(m.eqs).toContainEqual(["coaching_profiles", "active", true]);
    expect(m.eqs).toContainEqual(["team_members", "id", ["tm-khanh"]]);
  });

  it("drops a proposal whose day has passed", async () => {
    m.profile = { data: { ...(m.profile.data as object), proposed_one_on_one_on: "2026-12-01" }, error: null };
    expect((await readMyBooking(ACTOR, TODAY))?.proposedOn).toBeNull();
  });

  it("answers null for someone with no coaching profile", async () => {
    m.profile = { data: null, error: null };
    expect(await readMyBooking(ACTOR, TODAY)).toBeNull();
  });

  it("raises a failed profile or coach read instead of answering", async () => {
    m.profile = { data: null, error: { message: "timeout" } };
    await expect(readMyBooking(ACTOR, TODAY)).rejects.toBeInstanceOf(ReadFailure);
    m.profile = { data: { id: "profile-ana", coach_id: "tm-khanh", cadence_days: 14, one_on_ones_paused_at: null, proposed_one_on_one_on: null }, error: null };
    m.coach = { data: null, error: { message: "timeout" } };
    await expect(readMyBooking(ACTOR, TODAY)).rejects.toBeInstanceOf(ReadFailure);
  });
});
