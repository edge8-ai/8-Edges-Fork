import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// A colleague is named in the gallery by their display name. One with no name
// stored is "Unknown" in the tag picker, as the gallery always showed, never
// their email address (S.16.11 review).

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
  supabase: { from: (table: string) => builderFor(table) },
}));

import { taggablePeople } from "./gallery";

const nameless = { display_name: null, preferred_name: null, full_name: null, email: "private@example.test" };

beforeEach(() => resetFake());

describe("a colleague named in the gallery", () => {
  it("is their display name in the tag picker, and \"Unknown\" with no name, never the email", async () => {
    answerOnlySelectedColumns();
    // The second person holds two engagements and is still offered once.
    script("team_members", { data: [{ id: "tm-1", person_id: "p1" }, { id: "tm-2", person_id: "p2" }, { id: "tm-3", person_id: "p2" }] });
    const people = {
      data: [
        { id: "p1", ...nameless, avatar_url: null },
        { id: "p2", display_name: "Lan Trần", full_name: "Trần Thị Lan", email: "lan@example.test", avatar_url: "lan.png" },
      ],
    };
    script("people", people, people);
    expect(await taggablePeople()).toEqual([
      { person_id: "p2", name: "Lan Trần", avatar_url: "lan.png" },
      { person_id: "p1", name: "Unknown", avatar_url: null },
    ]);
  });

  it("offers nobody when the staff cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("team_members", { error: { message: "down" } });
    expect(await taggablePeople()).toEqual([]);
  });
});
