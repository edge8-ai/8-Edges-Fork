import { beforeEach, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { fullTimeTeam } = await import("./full-time-team");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

const SHOWN = { status: "active", start_date: "2026-01-05", end_date: null };

it("counts everyone who ever joined full time, with the name of their department, and hands on no id", async () => {
  script(
    "team_members",
    { data: [{ id: "m1", ...SHOWN }, { id: "m2", ...SHOWN, status: "alumni" }] },
    { data: [{ id: "m1", department_id: "d1" }, { id: "m2", department_id: null }] },
  );
  script("departments", { data: [{ id: "d1", name: "EO" }] });
  expect(await fullTimeTeam()).toEqual([
    { ...SHOWN, department: "EO" },
    { ...SHOWN, status: "alumni", department: null },
  ]);
  expect(calls[0].filters).toEqual([["eq", "employment_type", "full_time"]]);
});

it("raises when any of the three reads fails, so the page shows the error and not a smaller team", async () => {
  const down = { error: { message: "db down" } };
  const dates = { data: [{ id: "m1", ...SHOWN }] };
  script("team_members", down, dates, down, dates, { data: [{ id: "m1", department_id: "d1" }] });
  script("departments", down);
  for (let read = 0; read < 3; read += 1) await expect(fullTimeTeam()).rejects.toThrow("db down");
});
