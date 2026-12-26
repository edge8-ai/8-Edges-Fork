import { describe, expect, it } from "vitest";
import { inboxFactsFrom } from "./inbox-card-facts";

// TH.8. What the team Inbox is told about the cards its reminders name. The
// stored status decides whether a card is still work, as everywhere on the
// board: the database sets it from the card's column (ADR 0037), so a card in
// a Done or Not Doing lane is stored done or set aside.

const row = (id: string, over: Partial<Parameters<typeof inboxFactsFrom>[0][number]> = {}) => ({
  id,
  title: `Card ${id}`,
  status: "open",
  parent_task_id: null,
  archived_at: null,
  ...over,
});

describe("inboxFactsFrom", () => {
  it("calls an open card in a working lane still work", () => {
    expect(inboxFactsFrom([row("a")], []).get("a")).toEqual({ id: "a", title: "Card a", open: true, parent: null });
  });

  it("calls a card finished, set aside or archived no longer work", () => {
    const facts = inboxFactsFrom(
      [
        row("done", { status: "done" }),
        row("set-aside", { status: "not_doing" }),
        row("archived", { archived_at: "2026-10-17T00:00:00Z" }),
      ],
      [],
    );
    expect([...facts.values()].map((f) => [f.id, f.open])).toEqual([
      ["done", false],
      ["set-aside", false],
      ["archived", false],
    ]);
  });

  it("reads a subtask by its own tick", () => {
    const facts = inboxFactsFrom(
      [
        row("unticked", { parent_task_id: "p" }),
        row("ticked", { parent_task_id: "p", status: "done" }),
        row("set-aside-kid", { parent_task_id: "p", status: "not_doing" }),
        row("archived-kid", { parent_task_id: "p", archived_at: "2026-10-26T00:00:00Z" }),
      ],
      [{ id: "p", title: "W.1 Card" }],
    );
    expect([...facts.values()].map((f) => [f.id, f.open])).toEqual([
      ["unticked", true],
      ["ticked", false],
      ["set-aside-kid", false],
      ["archived-kid", false],
    ]);
  });

  it("names a subtask's card, and no parent when the parent was not read", () => {
    const facts = inboxFactsFrom([row("kid", { parent_task_id: "p" }), row("orphan", { parent_task_id: "missing" })], [{ id: "p", title: "W.123 Plan" }]);
    expect(facts.get("kid")?.parent).toEqual({ id: "p", title: "W.123 Plan" });
    expect(facts.get("orphan")?.parent).toBeNull();
  });
});
