import { describe, expect, it } from "vitest";
import { myWeek, type LoggedActivity } from "./my-week";

// The viewer's week: calls, follow-ups done and how many were late, and the
// on-time streak in working days. 20 Nov 2026 is a Friday, so the week began on
// Monday 16 Nov.

const TODAY = "2026-11-20";
const SINCE = "2026-11-09"; // a Monday: 10 working days to today

function row(dealId: string, on: string, followUpOn: string | null, opts: Partial<LoggedActivity> = {}): LoggedActivity {
  return { dealId, kind: "call", on, at: `${on}T02:00:00Z`, followUpOn, mine: true, ...opts };
}

describe("myWeek", () => {
  it("counts the viewer's calls from Monday to today, not emails, not others', not last week's", () => {
    const week = myWeek(
      [
        row("a", "2026-11-16", null),
        row("b", "2026-11-19", null),
        row("c", "2026-11-19", null, { mine: false }),
        row("d", "2026-11-13", null),
        row("e", "2026-11-18", null, { kind: "email" }),
      ],
      0,
      TODAY,
      SINCE,
    );
    expect(week.calls).toBe(2);
  });

  it("counts a follow-up done late when it was logged after the date then in force", () => {
    const week = myWeek(
      [
        row("a", "2026-11-10", "2026-11-17", { mine: false }),
        row("a", "2026-11-17", "2026-11-20"), // due 17th, done the 17th: on time
        row("a", "2026-11-20", "2026-11-24"), // due 20th, done the 20th: on time
        row("b", "2026-11-12", "2026-11-16"),
        row("b", "2026-11-18", "2026-11-23"), // due 16th, done the 18th: late
      ],
      0,
      TODAY,
      SINCE,
    );
    expect(week).toMatchObject({ followUps: 3, late: 1 });
  });

  it("never counts an opportunity's first follow-up late: its date came with the opportunity, not a logged row", () => {
    expect(myWeek([row("c", "2026-11-19", "2026-11-25")], 0, TODAY, SINCE)).toMatchObject({ followUps: 1, late: 0 });
  });

  it("does not count a note that keeps the date as a follow-up done", () => {
    expect(myWeek([row("a", "2026-11-18", null, { kind: "note" })], 0, TODAY, SINCE).followUps).toBe(0);
  });

  it("runs the streak from the working day after the last late one: late on Wednesday, so Thursday and Friday", () => {
    const week = myWeek([row("b", "2026-11-12", "2026-11-16"), row("b", "2026-11-18", "2026-11-23")], 0, TODAY, SINCE);
    expect(week).toMatchObject({ streak: 2, streakAtLeast: false });
  });

  it("is not broken by a colleague's late follow-up", () => {
    const week = myWeek([row("b", "2026-11-12", "2026-11-16"), row("b", "2026-11-18", "2026-11-23", { mine: false })], 0, TODAY, SINCE);
    expect(week).toMatchObject({ streak: 10, streakAtLeast: true });
  });

  it("counts every working day read when nothing was late, and says it may be longer", () => {
    expect(myWeek([], 0, TODAY, SINCE)).toEqual({ calls: 0, followUps: 0, late: 0, streak: 10, streakAtLeast: true });
  });

  it("has no streak while one of the viewer's follow-ups is overdue now", () => {
    expect(myWeek([], 1, TODAY, SINCE)).toMatchObject({ streak: 0, streakAtLeast: false });
  });
});
