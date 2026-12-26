import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// What the Team page's Clients tab is told about each placement (T1.113). The
// query itself is pinned in staff-assignments.test.ts; this suite scripts rows
// and reads the answer.

vi.mock("@/kernel/data/supabase", async () => (await import("@/kernel/data/testing/fake-company-os")).fakeSupabase());

import { activePlacementsWithClients } from "./staff-assignments";

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

type Over = {
  company?: [id: string, name: string | null];
  member?: string;
  name?: string | null;
  role?: string | null;
  since?: string | null;
};

function row({ company = ["c-1", "Acme"], member = "tm-1", name = "Dana Pham", role = null, since = null }: Over) {
  return {
    company_id: company[0],
    team_member_id: member,
    role_title: role,
    start_date: since,
    companies: { name: company[1] },
    team_members: {
      employee_number: "E001",
      employment_type: "full_time",
      people: name === null ? null : { display_name: name, preferred_name: null, full_name: null, email: null },
    },
  };
}

describe("activePlacementsWithClients (T1.113)", () => {
  it("answers one flat row per placement", async () => {
    script("staff_assignments", { data: [row({ role: "AI Officer", since: "2026-03-01" })] });
    expect(await activePlacementsWithClients()).toEqual([
      {
        company_id: "c-1",
        company_name: "Acme",
        team_member_id: "tm-1",
        name: "Dana Pham",
        employee_number: "E001",
        role: "AI Officer",
        employment_type: "full_time",
        start_date: "2026-03-01",
      },
    ]);
  });

  it("answers no role when the placement names none, or a blank one", async () => {
    script("staff_assignments", {
      data: [
        row({ member: "tm-1", name: "Ana Reyes", role: null }),
        row({ member: "tm-2", name: "Ben Okoro", role: "  " }),
      ],
    });
    expect((await activePlacementsWithClients()).map((p) => p.role)).toEqual([null, null]);
  });

  it("orders by company, then by person, and keeps two companies of one name apart", async () => {
    script("staff_assignments", {
      data: [
        row({ company: ["c-9", "Zenith"], member: "tm-1", name: "Ana Reyes" }),
        row({ company: ["c-2", "Acme"], member: "tm-2", name: "Ana Reyes" }),
        row({ company: ["c-1", "Acme"], member: "tm-3", name: "Dana Pham" }),
        row({ company: ["c-2", "Acme"], member: "tm-4", name: "Ben Okoro" }),
        row({ company: ["c-1", "Acme"], member: "tm-5", name: "Ánh Pham" }),
      ],
    });
    expect((await activePlacementsWithClients()).map((p) => [p.company_id, p.name])).toEqual([
      ["c-1", "Ánh Pham"],
      ["c-1", "Dana Pham"],
      ["c-2", "Ana Reyes"],
      ["c-2", "Ben Okoro"],
      ["c-9", "Ana Reyes"],
    ]);
  });

  it("still lists a placement whose company or person has no name", async () => {
    script("staff_assignments", { data: [row({ company: ["c-1", null], name: null })] });
    expect(await activePlacementsWithClients()).toMatchObject([{ company_name: "Unnamed client", name: "Unknown" }]);
  });

  it("answers an empty list when nobody is placed, and raises when the read fails", async () => {
    script("staff_assignments", { data: [] }, { error: { message: "timeout" } });
    expect(await activePlacementsWithClients()).toEqual([]);
    await expect(activePlacementsWithClients()).rejects.toThrow("read failed: [contacts/staff-assignments] active placements: timeout");
  });
});
