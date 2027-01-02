import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The Onboarding screen shows counts to anyone who may open it, and names and
// exit reasons only to a holder of the team's records (org.people). These prove
// the reader never builds the person-level rows for a reader without it, so no
// later change to the page or its components can show or serialize them, that
// contractors are not counted as hires, and that a failed read raises instead
// of answering "nobody left".
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { hiringOutcomes } = await import("./outcomes");

const TODAY = "2026-11-11";
const person = (name: string) => ({ full_name: name, display_name: name, preferred_name: null, email: null });
const HIRES = [
  { id: "tm-stay", status: "active", employment_stage: "full_time", start_date: "2026-06-05", end_date: null, probation_ends_on: "2026-08-04", termination_reason: null, people: person("Stayed Person") },
  { id: "tm-now", status: "active", employment_stage: "probation", start_date: "2026-09-14", end_date: null, probation_ends_on: "2026-11-13", termination_reason: null, people: person("Probation Person") },
  { id: "tm-term", status: "alumni", employment_stage: "probation", start_date: "2026-09-03", end_date: "2026-10-30", probation_ends_on: "2026-11-01", termination_reason: "involuntary", termination_note: "Missed the first two client deadlines.", people: person("Left Marked") },
  // No stage on the record: counted by the last day falling inside sixty days of the start.
  { id: "tm-early", status: "alumni", employment_stage: null, start_date: "2026-05-11", end_date: "2026-05-27", probation_ends_on: null, termination_reason: null, people: person("Left Early") },
  // Left after passing probation: not a probation loss.
  { id: "tm-later", status: "alumni", employment_stage: "full_time", start_date: "2025-12-03", end_date: "2026-09-30", probation_ends_on: "2026-02-01", termination_reason: "voluntary", people: person("Left Later") },
];
const scriptHires = () => script("team_members", { data: HIRES }, { data: null, count: 17 });

beforeEach(() => {
  resetFake();
  vi.clearAllMocks();
});

describe("hiringOutcomes", () => {
  it("counts who stayed, who is on probation and who left before it ended", async () => {
    scriptHires();
    const out = await hiringOutcomes(TODAY, { people: false });
    expect(out).toMatchObject({ hires: 5, onProbation: 1, lost: 2, stayed: 2, leftThisYear: 17 });
  });

  it("reads employees only: a contractor has no probation to count", async () => {
    scriptHires();
    await hiringOutcomes(TODAY, { people: false });
    const hiresRead = calls.find((c) => c.table === "team_members" && c.filters.some(([op, col]) => op === "gte" && col === "start_date"))!;
    expect(hiresRead.filters).toContainEqual(["neq", "employment_type", "contract"]);
  });

  it("builds no person-level row for a reader without the team's records", async () => {
    scriptHires();
    const out = await hiringOutcomes(TODAY, { people: false });
    expect(out.exits).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/Left Marked|Left Early|involuntary/);
    // Their onboarding records are not even read.
    expect(calls.some((c) => c.table === "onboarding_plans")).toBe(false);
  });

  it("lists who left, with the reason and their onboarding, for a holder", async () => {
    scriptHires();
    script("onboarding_plans", { data: [{ team_member_id: "tm-term", plan_url: "https://example.test/plan", plan_path: null }] });
    const out = await hiringOutcomes(TODAY, { people: true });
    expect(out.exits.map((x) => x.name)).toEqual(["Left Marked", "Left Early"]);
    expect(out.exits[0]).toMatchObject({ reason: "involuntary", note: "Missed the first two client deadlines.", dayLeft: 58, hadPlan: true, hadRecord: true });
    expect(out.exits[1]).toMatchObject({ note: null, dayLeft: 17, hadRecord: false });
  });

  // Someone the company let go is terminated, not alumni. Until 22 Dec 2026
  // they were missing from the year's count and counted here as having stayed.
  it("counts a terminated person as having left, in probation and in the year", async () => {
    const letGo = { id: "tm-let-go", status: "terminated", employment_stage: null, start_date: "2026-08-03", end_date: "2026-09-01", probation_ends_on: null, termination_reason: "involuntary", people: person("Let Go") };
    script("team_members", { data: [...HIRES, letGo] }, { data: null, count: 20 });
    script("onboarding_plans", { data: [] });
    const out = await hiringOutcomes(TODAY, { people: true });
    expect(out).toMatchObject({ hires: 6, onProbation: 1, lost: 3, stayed: 2 });
    // The latest last day first, though the rows arrive in another order.
    expect(out.exits.map((x) => x.name)).toEqual(["Left Marked", "Let Go", "Left Early"]);
    const yearRead = calls.find((c) => c.table === "team_members" && c.filters.some(([, col]) => col === "end_date"))!;
    expect(yearRead.filters).toContainEqual(["in", "status", ["alumni", "terminated"]]);
  });

  it("raises when the hires cannot be read, never answering that nobody left", async () => {
    script("team_members", { data: null, error: { message: "timeout" } }, { data: null, count: 0 });
    await expect(hiringOutcomes(TODAY, { people: true })).rejects.toThrow(/timeout/);
  });
});
