import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import type { NextStep } from "./next-step";
import { mustDoCount, todayGroups } from "./today-groups";

// Today's four groups. Tuesday 8 December 2026 is today, so "the next 7 days"
// runs to Tuesday 15 December.

const TODAY = "2026-12-08";

type Row = { id: string; stage: string; step: NextStep };
const row = (id: string, stage: string, due: string | null, more: Partial<NextStep> = {}): Row => ({ id, stage, step: { text: id, due, ...more } });
const ids = (rows: readonly Row[]) => rows.map((r) => r.id);
const grouped = (rows: Row[]) => {
  const g = todayGroups(rows, PROFILE, TODAY);
  return { must: ids(g.must), important: ids(g.important), attention: ids(g.attention), nurture: ids(g.nurture) };
};
const NONE = { must: [] as string[], important: [] as string[], attention: [] as string[], nurture: [] as string[] };

describe("todayGroups · a date the contract sets", () => {
  it("is Must do when due today or past, Attention in the next 7 days, and not on Today further out", () => {
    expect(
      grouped([
        row("deposit-late", "ordered", "2026-12-04", { hard: true }),
        row("deposit-today", "ordered", TODAY, { hard: true }),
        row("fitting-friday", "ordered", "2026-12-11", { hard: true }),
        row("fitting-in-7", "ordered", "2026-12-15", { hard: true }),
        row("fitting-in-8", "ordered", "2026-12-16", { hard: true }),
      ]),
    ).toEqual({ ...NONE, must: ["deposit-late", "deposit-today"], attention: ["fitting-friday", "fitting-in-7"] });
  });

  it("is Must do once due, never only Important, before it is won too", () => {
    expect(grouped([row("won", "ordered", "2026-12-07"), row("open", "quoted", "2026-12-07", { hard: true })]).must).toEqual(["open", "won"]);
  });

  it("leaves out a won one with nothing due", () => {
    expect(grouped([row("ordered", "ordered", null), row("fitted", "fitted", null, { hard: true })])).toEqual(NONE);
  });
});

describe("todayGroups · a confirm", () => {
  it("is Must do once its day has come, even when it is not yet more than 2 days late", () => {
    const rows = [row("confirm-today", "waiting", TODAY, { confirm: true }), row("confirm-late", "waiting", "2026-12-07", { confirm: true })];
    expect(grouped(rows).must).toEqual(["confirm-late", "confirm-today"]);
  });

  it("waits in Attention when it is due later this week, and is off Today further out", () => {
    const rows = [row("thursday", "waiting", "2026-12-10", { confirm: true }), row("in-8", "waiting", "2026-12-16", { confirm: true })];
    expect(grouped(rows)).toEqual({ ...NONE, attention: ["thursday"] });
  });

  it("goes above every other Must do", () => {
    const rows = [row("new-late", "new", "2026-12-01"), row("confirm", "waiting", TODAY, { confirm: true }), row("deposit", "ordered", "2026-12-02", { hard: true })];
    expect(grouped(rows).must).toEqual(["confirm", "new-late", "deposit"]);
  });
});

describe("todayGroups · any other next step", () => {
  it("is Must do as soon as it is due at a stage the profile marks so", () => {
    expect(grouped([row("new", "new", TODAY), row("survey", "survey", "2026-12-07")]).must).toEqual(["survey", "new"]);
  });

  it("is Important when due today or up to 2 days late, and Must do once more than 2 days late", () => {
    expect(
      grouped([
        row("quoted-today", "quoted", TODAY),
        row("quoted-2-late", "quoted", "2026-12-06"),
        row("quoted-3-late", "quoted", "2026-12-05"),
        row("contract-today", "contract", TODAY),
      ]),
    ).toEqual({ ...NONE, must: ["quoted-3-late"], important: ["quoted-2-late", "quoted-today", "contract-today"] });
  });

  it("is Attention when due in the next 7 days, whatever its stage, and not on Today further out", () => {
    const rows = [row("new-tomorrow", "new", "2026-12-09"), row("contract-in-7", "contract", "2026-12-15"), row("quoted-in-8", "quoted", "2026-12-16")];
    expect(grouped(rows)).toEqual({ ...NONE, attention: ["new-tomorrow", "contract-in-7"] });
  });
});

describe("todayGroups · Nurture", () => {
  it("holds the lost ones' contacts due in the next 7 days, late ones included, and never as a Must do", () => {
    expect(
      grouped([
        row("10-late", "lost", "2026-11-28"),
        row("today", "lost", TODAY, { hard: true, confirm: true }),
        row("in-5", "lost", "2026-12-13"),
        row("in-9", "lost", "2026-12-17"),
        row("stopped", "lost", null),
      ]),
    ).toEqual({ ...NONE, nurture: ["10-late", "today", "in-5"] });
  });
});

describe("todayGroups · order", () => {
  it("runs each group earliest first, and on one day new ones first, then contract dates, then the rest", () => {
    const g = grouped([
      row("plain", "new", TODAY),
      row("hard", "ordered", TODAY, { hard: true }),
      row("new", "new", TODAY, { isNew: true }),
      row("older", "survey", "2026-12-03"),
      row("week-2", "quoted", "2026-12-12"),
      row("week-1", "quoted", "2026-12-09"),
    ]);
    expect(g.must).toEqual(["older", "new", "hard", "plain"]);
    expect(g.attention).toEqual(["week-1", "week-2"]);
  });
});

describe("mustDoCount", () => {
  it("counts the rows Today puts in Must do, and nothing else", () => {
    const rows = [row("new", "new", TODAY), row("deposit", "ordered", "2026-12-04", { hard: true }), row("quoted", "quoted", TODAY), row("lost", "lost", "2026-11-20"), row("tomorrow", "new", "2026-12-09")];
    expect(mustDoCount(rows, PROFILE, TODAY)).toBe(2);
    expect(mustDoCount([], PROFILE, TODAY)).toBe(0);
  });
});
