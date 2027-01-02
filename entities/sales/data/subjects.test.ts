import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { contactRow } from "./__fixtures__/records";

// What opportunities are about. One subject is one row however it was typed, so
// the next enquiry about it finds who it was with.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const listHolidayDates = vi.hoisted(() => vi.fn());
vi.mock("@/entities/time-off", () => ({ listHolidayDates }));

const { subjectAt, subjectIdFor, subjectKey, subjectLine, subjectsMatching } = await import("./subjects");
const { holidaysAround } = await import("./follow-ups");

const KITCHEN = { id: "sub-1", name: "14 Example Street", detail: "Exampleville" };

beforeEach(() => resetFake());

describe("a subject's name", () => {
  it("is one key however it is spaced or cased", () => {
    expect(subjectKey(" 14  Example Street ", "EXAMPLEVILLE")).toBe("14 example street exampleville");
    expect(subjectKey("14 Example Street", " ")).toBe("14 example street");
  });

  it("reads on one line, the detail after a comma", () => {
    expect(subjectLine(KITCHEN)).toBe("14 Example Street, Exampleville");
    expect(subjectLine({ name: "Unit 4", detail: "" })).toBe("Unit 4");
  });
});

describe("finding one", () => {
  it("matches the start of what is typed, a comma between name and detail or not", async () => {
    script("sales_subjects", { data: [] }, { data: [KITCHEN] });
    script("sales_subject_contacts", { data: [contactRow()] });
    expect(await subjectsMatching("profile-1", "14 Example Street, Ex")).toEqual([{ ...KITCHEN, contacts: [contactRow()] }]);
    expect(calls.filter((c) => c.table === "sales_subjects").map((c) => c.filters.at(-1))).toEqual([
      ["ilike", "subject_key", "14 example street, ex%"],
      ["ilike", "subject_key", "14 example street ex%"],
    ]);
  });

  it("asks nothing for fewer than three characters", async () => {
    expect(await subjectsMatching("profile-1", " 14 ")).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("looks within its own profile, and answers null when there is none", async () => {
    script("sales_subjects", { data: [] });
    expect(await subjectAt("profile-1", "14 Example Street", "Exampleville")).toBeNull();
    expect(calls[0].filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "subject_key", "14 example street exampleville"]]);
  });
});

describe("subjectIdFor", () => {
  const id = () => subjectIdFor("profile-1", " 14 Example  Street", "Exampleville");

  it("makes it, on one line", async () => {
    script("sales_subjects", { data: [{ id: "sub-1" }] });
    expect(await id()).toBe("sub-1");
    expect(calls[0].payloads[0]).toEqual({ profile_id: "profile-1", name: "14 Example Street", detail: "Exampleville" });
    expect(calls[0].options[0]).toEqual({ onConflict: "profile_id,subject_key", ignoreDuplicates: true });
  });

  it("answers the one there is when somebody made it meanwhile, and throws when there is none", async () => {
    script("sales_subjects", { data: [] }, { data: [KITCHEN] });
    script("sales_subject_contacts", { data: [] });
    expect(await id()).toBe("sub-1");
    script("sales_subjects", { data: [] }, { data: [] });
    await expect(id()).rejects.toThrow("was not saved");
  });
});

it("reads the public holidays a year and more each way", async () => {
  listHolidayDates.mockResolvedValue(["2027-01-01"]);
  expect(await holidaysAround("2026-11-27")).toEqual(new Set(["2027-01-01"]));
  expect(listHolidayDates).toHaveBeenCalledWith("2025-10-23", "2028-01-01");
});
