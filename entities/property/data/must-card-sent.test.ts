import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventPayload } from "@/kernel/events";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { source } from "../adapters";
import { arrears, metaFor } from "../lib/__fixtures__/cards";
import { mustRow } from "../lib/__fixtures__/must";
import { mustCardSubjectId } from "../lib/must-cards";
import { BOARD_ID, scriptBoard, scriptNoBoard } from "./__fixtures__/board";

// Moving a must do's card to Done says it was sent, and the property system is asked. What that check
// answers is must-recheck.test.ts's; here it is a stand-in, and so is the move itself.
const { landCardAsSystem, recheckMustCard } = vi.hoisted(() => ({ landCardAsSystem: vi.fn(), recheckMustCard: vi.fn() }));
vi.mock("@/entities/boards", async () => ({
  ...(await vi.importActual<typeof import("@/entities/boards/data/subject-cards")>("@/entities/boards/data/subject-cards")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/board-directory")>("@/entities/boards/lib/board-directory")),
  landCardAsSystem,
}));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) }, companyOsUntyped: { from: (t: string) => builderFor(t) } }));
vi.mock("./must-recheck", () => ({ recheckMustCard }));

import { onMustCardCompleted, settleMustCard } from "./must-card-sent";

const must = { id: arrears(1).id, stage: 1 };
const SUBJECT = mustCardSubjectId(must);
const TO_WAITING = { taskId: "card-1", toColumnId: "c-waiting", label: "Property lists", note: `Sent here, waiting for ${source.name}` };

type Completed = EventPayload<"board.card.completed">;
/** What boards announces when a card reaches Done. */
const completed = (over: Partial<Completed> = {}): Completed => ({
  taskId: "card-1",
  boardSlug: "property",
  subjectType: "property:must",
  subjectId: SUBJECT,
  title: "First arrears notice · 1 Example St, Sampleton",
  assigneeId: "p-mika",
  actorPersonId: "p-mika",
  ...over,
});
const doneCard = (over: Record<string, unknown> = {}) => script("tasks", { data: [{ id: "card-1", board_id: BOARD_ID, status: "done", subject_id: SUBJECT, metadata: metaFor(must), ...over }] });
const listed = (over: Parameters<typeof mustRow>[1] = {}) => script("property_must_do", { data: [mustRow(must.id, over)] });

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  landCardAsSystem.mockReset().mockResolvedValue({ ok: true });
  recheckMustCard.mockReset().mockResolvedValue("still-open");
});

describe("a person moves a must do's card to Done", () => {
  it("stays in Done when the property system agrees", async () => {
    doneCard();
    listed();
    recheckMustCard.mockResolvedValue("confirmed");
    await onMustCardCompleted(completed());
    expect(recheckMustCard).toHaveBeenCalledWith(expect.objectContaining({ ...must, rule: "arrears" }));
    expect(landCardAsSystem).not.toHaveBeenCalled();
    expect(calls.find((c) => c.table === "property_must_do")?.filters).toEqual([["eq", "must_id", must.id], ["eq", "stage", 1]]);
  });

  it.each(["still-open", "waits-for-sync", "clears-at-sync"])("waits when the property system answers %s, and its history says for what", async (answer) => {
    doneCard();
    listed();
    scriptBoard();
    recheckMustCard.mockResolvedValue(answer);
    await onMustCardCompleted(completed());
    expect(landCardAsSystem.mock.calls).toEqual([[TO_WAITING]]);
  });

  it("waits too when its must do is only coming up: the card stands for it in every state", async () => {
    doneCard();
    listed({ state: "soon", days_past_trigger: -1 });
    scriptBoard();
    await onMustCardCompleted(completed());
    expect(landCardAsSystem.mock.calls).toEqual([[TO_WAITING]]);
  });

  it("goes back to To do on a board with no Waiting column", async () => {
    doneCard();
    listed();
    scriptBoard({ waiting: false });
    await onMustCardCompleted(completed());
    expect(landCardAsSystem.mock.calls).toEqual([[{ ...TO_WAITING, toColumnId: "c-todo" }]]);
  });

  it("reads nothing for a card that is not a must do's", async () => {
    await onMustCardCompleted(completed({ subjectType: "property:task" }));
    await onMustCardCompleted(completed({ subjectType: null, subjectId: null }));
    expect(calls).toEqual([]);
  });

  it("does nothing when the must do is gone, as after the sync's own close, or its rule is being tried out", async () => {
    doneCard();
    script("property_must_do", { data: [] });
    await onMustCardCompleted(completed({ actorPersonId: null }));
    doneCard();
    listed({ rule_status: "shadow" });
    await onMustCardCompleted(completed());
    expect(recheckMustCard).not.toHaveBeenCalled();
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });

  it("does nothing when the card has left Done, is gone, or says it is for another must do", async () => {
    doneCard({ status: "open" });
    await onMustCardCompleted(completed());
    script("tasks", { data: [] });
    await onMustCardCompleted(completed());
    doneCard({ metadata: metaFor({ id: must.id, stage: 2 }) });
    await onMustCardCompleted(completed());
    expect(calls.some((c) => c.table === "property_must_do")).toBe(false);
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });

  it("raises when the card must leave Done and cannot, so the failure is recorded", async () => {
    doneCard();
    listed();
    scriptBoard();
    landCardAsSystem.mockResolvedValue({ ok: false, error: "column gone" });
    await expect(onMustCardCompleted(completed())).rejects.toThrow("column gone");
    doneCard({ board_id: "b-other" });
    listed();
    scriptBoard();
    await expect(onMustCardCompleted(completed())).rejects.toThrow("not on the property board");
  });
});

describe("marking a must do sent on the list moves its card", () => {
  it("to Done when the property system agrees", async () => {
    scriptBoard();
    script("tasks", { data: [{ id: "card-1" }] });
    await settleMustCard(must, "confirmed");
    expect(landCardAsSystem.mock.calls).toEqual([[{ taskId: "card-1", toColumnId: "c-done", label: `Property lists: ${source.name} cleared it` }]]);
    expect(calls.find((c) => c.table === "tasks")?.filters).toEqual(
      expect.arrayContaining([["eq", "board_id", BOARD_ID], ["eq", "subject_type", "property:must"], ["eq", "subject_id", SUBJECT], ["eq", "status", "open"]]),
    );
  });

  it("to Waiting when it does not yet", async () => {
    scriptBoard();
    script("tasks", { data: [{ id: "card-1" }] });
    await settleMustCard(must, "waits-for-sync");
    expect(landCardAsSystem.mock.calls).toEqual([[TO_WAITING]]);
  });

  it("nowhere when it has no open card, or there is no property board", async () => {
    scriptBoard();
    script("tasks", { data: [] });
    await settleMustCard(must, "confirmed");
    scriptNoBoard();
    await settleMustCard(must, "confirmed");
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });

  it("never fails what the person did: a move that fails is logged", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    scriptBoard();
    script("tasks", { data: [{ id: "card-1" }] });
    landCardAsSystem.mockRejectedValue(new Error("column gone"));
    await expect(settleMustCard(must, "still-open")).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalledWith("[property] must-do card not moved after it was marked sent", "column gone");
    logged.mockRestore();
  });
});
