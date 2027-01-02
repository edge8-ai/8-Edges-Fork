import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { PORTAL_STATUSES } from "@/kernel/identity/team-statuses";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/entities/org/lib/reviews", () => ({ openReviewCycle: vi.fn(), reviewLinkPath: vi.fn(), REVIEW_COLUMNS: "id" }));
vi.mock("./ask-raters", () => ({ askRaters: vi.fn() }));

import { findTeamMembers, getSubject } from "./requests";

const ANA = "11111111-1111-4111-8111-111111111111";
const BAO = "22222222-2222-4222-8222-222222222222";
const LEE = "99999999-9999-4999-8999-999999999999";
const found = { teamMemberId: ANA, name: "Ana Silva", managerId: LEE, employmentStage: "probation", probationEndsOn: "2027-01-31" };

beforeEach(() => resetFake());

describe("findTeamMembers", () => {
  it("searches current staff by the given name too, and asks about the match alone", async () => {
    script(
      "team_members",
      { data: [{ id: ANA }, { id: BAO }] },
      { data: [{ id: ANA, people: { display_name: "Ana Silva", first_name: "Anabel" } }, { id: BAO, people: { display_name: "Bao Vo", first_name: "Bao" } }] },
      { data: [{ id: ANA, manager_id: LEE }] },
      { data: [{ id: ANA, employment_stage: "probation", probation_ends_on: "2027-01-31" }] },
    );
    expect(await findTeamMembers("anabel")).toEqual([found]);
    expect(calls.map((c) => c.filters)).toEqual([[["in", "status", PORTAL_STATUSES]], [["in", "id", [ANA, BAO]]], [["in", "id", [ANA]]], [["in", "id", [ANA]]]]);
  });
});

describe("getSubject", () => {
  it("answers the member with their manager and probation", async () => {
    script(
      "team_members",
      { data: [{ id: ANA, people: { display_name: "Ana Silva" } }] },
      { data: [{ id: ANA, manager_id: LEE }] },
      { data: [{ id: ANA, employment_stage: "probation", probation_ends_on: "2027-01-31" }] },
    );
    expect(await getSubject(ANA)).toEqual(found);
  });

  it("answers null for nobody, and for a read that failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("team_members", { data: [] }, { error: { message: "down" } });
    expect(await getSubject(ANA)).toBeNull();
    expect(await getSubject(ANA)).toBeNull();
  });
});
