import { beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_ROWS, ReadFailure } from "@/kernel/data/read";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import {
  countsWithout,
  listOwnerOf,
  parkItem,
  readLegalNamed,
  readMember,
  readPersonCounts,
  readPersonItem,
  readPersonItems,
  readTeamCounts,
  readTeamItems,
  teamOrder,
  unparkItem,
} from "./lists";

// Invented people, properties and records.
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const itemRow = (n: number, over: Record<string, unknown> = {}) => ({
  item_id: `task:${ID(n)}`,
  kind: "task",
  source_id: ID(n),
  unit_id: `unit-${n}`,
  relation: "unit",
  title: `Sample task ${n}`,
  address_text: `${n} Example St, Sampleton`,
  item_date: "2026-11-02",
  date_kind: "due",
  bucket: "overdue",
  days_late: 4,
  assignee_id: "m-2",
  assignee_name: "Noor",
  legal_safety: false,
  money_at_risk: null,
  tag: null,
  arrears_due: false,
  parked_until: null,
  ...over,
});

beforeEach(() => resetFake());

describe("readPersonCounts", () => {
  it("counts one person's items by group and by relation, from the count view only", async () => {
    script("property_person_counts", {
      data: [
        { relation: "assigned", bucket: "overdue", n: 2 },
        { relation: "unit", bucket: "overdue", n: 6 },
        { relation: "unit", bucket: "today", n: 3 },
        { relation: "assigned", bucket: "week", n: 11 },
        { relation: "unit", bucket: "aged", n: 4 },
        { relation: "assigned", bucket: "later", n: 20 },
        { relation: "assigned", bucket: "nodate", n: 9 },
      ],
    });

    const counts = await readPersonCounts("m-1");

    expect(calls.map((c) => c.table)).toEqual(["property_person_counts"]);
    expect(calls[0].filters).toEqual([["eq", "member_id", "m-1"]]);
    expect(counts).toEqual({ now: 11, week: 11, later: 20, nodate: 9, aged: 4, overdue: 8, today: 3, total: 55, assigned: 42, unit: 13 });
  });

  it("says zero for a group with no rows, so a count is never missing", async () => {
    script("property_person_counts", { data: [] });
    expect(await readPersonCounts("m-1")).toEqual({ now: 0, week: 0, later: 0, nodate: 0, aged: 0, overdue: 0, today: 0, total: 0, assigned: 0, unit: 0 });
  });

  it("raises when the read fails, so a failure never reads as nothing to do", async () => {
    script("property_person_counts", { error: { message: "relation does not exist" } });
    await expect(readPersonCounts("m-1")).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("countsWithout", () => {
  const counts = { now: 11, week: 11, later: 20, nodate: 9, aged: 4, overdue: 8, today: 3, total: 55, assigned: 42, unit: 13 };

  it("leaves out the items Must do moved up, by their own group and relation, so the tabs match the list", async () => {
    script("property_person_items", {
      data: [
        { relation: "unit", bucket: "overdue" },
        { relation: "unit", bucket: "overdue" },
        { relation: "assigned", bucket: "nodate" },
      ],
    });
    const ids = new Set([`arrears:${ID(1)}`, `arrears:${ID(2)}`, `task:${ID(3)}`]);

    const out = await countsWithout(counts, "m-1", ids);

    expect(calls[0].filters).toEqual([
      ["eq", "member_id", "m-1"],
      ["in", "item_id", [...ids]],
    ]);
    expect(out).toEqual({ now: 9, week: 11, later: 20, nodate: 8, aged: 4, overdue: 6, today: 3, total: 52, assigned: 41, unit: 11 });
    expect(counts.now).toBe(11);
  });

  it("reads nothing when nothing moved up", async () => {
    expect(await countsWithout(counts, "m-1", new Set())).toBe(counts);
    expect(calls).toEqual([]);
  });

  it("raises when the read fails, so a count is never quietly wrong", async () => {
    script("property_person_items", { error: { message: "boom" } });
    await expect(countsWithout(counts, "m-1", new Set([`arrears:${ID(1)}`]))).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("readPersonItems", () => {
  it("reads only the group's buckets for one person, in the views' order, split by relation", async () => {
    script("property_person_items", {
      data: [
        itemRow(1),
        itemRow(2, { relation: "assigned", bucket: "today", days_late: 0, item_date: "2026-11-06" }),
        itemRow(3, { address_text: null, money_at_risk: "240.25", kind: "arrears", tag: "Break lease" }),
      ],
    });

    const out = await readPersonItems("m-1", "now");

    const read = calls[0];
    expect(read.table).toBe("property_person_items");
    expect(read.filters).toEqual([
      ["eq", "member_id", "m-1"],
      ["in", "bucket", ["overdue", "today"]],
    ]);
    // Six sorts: rent far enough behind, legal or safety, priority, money at risk, date, id.
    expect(read.ops.filter((o) => o === "order")).toHaveLength(6);
    expect(out.assigned.map((i) => i.id)).toEqual([`task:${ID(2)}`]);
    expect(out.unit.map((i) => i.id)).toEqual([`task:${ID(1)}`, `task:${ID(3)}`]);
    expect(out.unit[1]).toMatchObject({ address: null, moneyAtRisk: 240.25, kind: "arrears", tag: "Break lease", sourceId: ID(3) });
    expect(out.parked).toEqual([]);
  });

  it("keeps parked items apart, so they show as parked and stay in the counts", async () => {
    script("property_person_items", { data: [itemRow(1, { parked_until: "2026-11-09" }), itemRow(2)] });
    const out = await readPersonItems("m-1", "now");
    expect(out.parked.map((i) => i.parkedUntil)).toEqual(["2026-11-09"]);
    expect(out.unit).toHaveLength(1);
  });

  it("says who an item is with: a name, a login the property system no longer lists, or nobody", async () => {
    script("property_person_items", { data: [itemRow(1), itemRow(2, { assignee_name: null }), itemRow(3, { assignee_id: null, assignee_name: null })] });
    const out = await readPersonItems("m-1", "now");
    expect(out.unit.map((i) => i.assignee)).toEqual([{ name: "Noor" }, "unlisted", null]);
  });

  it("asks for the aged bucket alone for the Aged group", async () => {
    script("property_person_items", { data: [] });
    await readPersonItems("m-1", "aged");
    expect(calls[0].filters).toContainEqual(["in", "bucket", ["aged"]]);
  });

  it("reads past one page, so a long group is never cut short", async () => {
    script("property_person_items", { data: Array.from({ length: PAGE_ROWS }, (_, i) => itemRow(i, { bucket: "later" })) });
    script("property_person_items", { data: [itemRow(PAGE_ROWS, { relation: "assigned", bucket: "later" })] });

    const out = await readPersonItems("m-1", "later");

    expect(calls).toHaveLength(2);
    expect(out.unit).toHaveLength(PAGE_ROWS);
    expect(out.assigned).toHaveLength(1);
  });

  it("raises when the read fails", async () => {
    script("property_person_items", { error: { message: "timeout" } });
    await expect(readPersonItems("m-1", "now")).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("readPersonItem", () => {
  it("finds an item only on that person's own list", async () => {
    script("property_person_items", { data: [itemRow(1)] }, { data: [] });
    expect((await readPersonItem("m-1", `task:${ID(1)}`))?.id).toBe(`task:${ID(1)}`);
    expect(calls[0].filters).toEqual([
      ["eq", "member_id", "m-1"],
      ["eq", "item_id", `task:${ID(1)}`],
    ]);
    expect(await readPersonItem("m-2", `task:${ID(1)}`)).toBeNull();
  });
});

describe("readTeamCounts", () => {
  it("counts each team in the agency's order, people in no team last, and items with no owner apart", async () => {
    script("property_team_counts", {
      data: [
        { team: null, no_owner: false, bucket: "nodate", n: 1 },
        { team: "Green Team", no_owner: false, bucket: "today", n: 3 },
        { team: "Blue Team", no_owner: false, bucket: "overdue", n: 5 },
        { team: "Blue Team", no_owner: false, bucket: "week", n: 2 },
        { team: null, no_owner: true, bucket: "aged", n: 2 },
      ],
    });
    script("property_groups", { data: [{ name: "blue", label: "Blue Team" }, { name: "Green Team", label: null }] });

    const out = await readTeamCounts();

    expect(out.overall).toMatchObject({ now: 8, week: 2, nodate: 1, aged: 2, total: 13 });
    expect(out.teams.map((t) => t.team)).toEqual(["Blue Team", "Green Team", null]);
    expect(out.teams[0].counts).toMatchObject({ now: 5, week: 2, total: 7 });
    expect(out.noOwner).toMatchObject({ aged: 2, total: 2 });
    expect(out.teams.reduce((n, t) => n + t.counts.total, 0) + out.noOwner.total).toBe(out.overall.total);
  });

  it("puts a team the agency has not ordered after the ones it has, and before no team", () => {
    const order = ["Blue Team", "Green Team"];
    expect(["Zed", null, "Green Team", "Amber", "Blue Team"].sort((a, b) => teamOrder(order, a, b))).toEqual(["Blue Team", "Green Team", "Amber", "Zed", null]);
  });
});

describe("readTeamItems", () => {
  it("reads one team's items in one group", async () => {
    script("property_owner_items", { data: [itemRow(1)] });
    expect(await readTeamItems({ team: "Blue Team" }, "now")).toHaveLength(1);
    expect(calls[0].filters).toEqual([
      ["eq", "team", "Blue Team"],
      ["in", "bucket", ["overdue", "today"]],
    ]);
  });

  it("keeps the items of people in no team apart from the items with no owner", async () => {
    script("property_owner_items", { data: [] }, { data: [] });
    await readTeamItems("no-owner", "aged");
    expect(calls[0].filters[0]).toEqual(["is", "owner_id", null]);
    await readTeamItems("no-team", "aged");
    expect(calls[1].filters.slice(0, 2)).toEqual([
      ["is", "team", null],
      ["not", "owner_id", "is", null],
    ]);
  });
});

describe("listOwnerOf", () => {
  it("is the person's own list when nothing is said about the login", async () => {
    script("property_member_links", { data: [] });
    expect(await listOwnerOf("m-1")).toEqual({ kind: "own", memberId: "m-1" });
  });
  it("is the other person's list for an alias", async () => {
    script("property_member_links", { data: [{ kind: "alias", alias_of: "m-1" }] });
    expect(await listOwnerOf("m-1b")).toEqual({ kind: "alias", memberId: "m-1" });
  });
  it("is no list for a shared account", async () => {
    script("property_member_links", { data: [{ kind: "shared", alias_of: null }] });
    expect(await listOwnerOf("m-9")).toEqual({ kind: "shared" });
  });
});

describe("readMember", () => {
  it("finds only a login the property system still lists", async () => {
    script("property_members", { data: [] });
    expect(await readMember("m-1")).toBeNull();
    expect(calls[0].filters).toEqual([
      ["eq", "id", "m-1"],
      ["eq", "is_present", true],
    ]);
  });
});

describe("readLegalNamed", () => {
  it("is false until the agency names something as legal or safety", async () => {
    script("property_settings", { data: [] }, { data: [{ value: { kinds: [], title_contains: [] } }] });
    expect(await readLegalNamed()).toBe(false);
    expect(await readLegalNamed()).toBe(false);
  });
  it("is true once it does", async () => {
    script("property_settings", { data: [{ value: { title_contains: ["Smoke alarm"] } }] });
    expect(await readLegalNamed()).toBe(true);
  });
});

describe("parking an item", () => {
  it("parks one item on one person's list, and moves the day when it is parked again", async () => {
    script("property_parked", {}, {});
    await parkItem({ memberId: "m-1", itemId: "task:1", until: "2026-11-09", by: "p-1" });
    expect(calls[0].payloads[0]).toMatchObject({ member_id: "m-1", item_id: "task:1", until_on: "2026-11-09", parked_by: "p-1" });
    expect(calls[0].options[0]).toEqual({ onConflict: "member_id,item_id" });
    await unparkItem("m-1", "task:1");
    expect(calls[1].filters).toEqual([
      ["eq", "member_id", "m-1"],
      ["eq", "item_id", "task:1"],
    ]);
  });

  it("hands back what the database said, so the action can say it did not work", async () => {
    script("property_parked", { error: { message: "nope" } });
    expect((await parkItem({ memberId: "m-1", itemId: "task:1", until: "2026-11-09", by: "p-1" })).error?.message).toBe("nope");
  });
});
