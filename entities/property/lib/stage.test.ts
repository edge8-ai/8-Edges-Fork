import { describe, expect, it } from "vitest";
import { stageLine, type StageStep } from "./stage";

// Invented steps.
const step = (rank: number, name: string | null, done = false): StageStep => ({ taskId: "k-1", rank, name, done });
const line = (...steps: StageStep[]) => stageLine(steps, "Sample PMS");

describe("stageLine", () => {
  it("counts the steps ticked and names the next one after the last ticked, whatever order they come in", () => {
    expect(line(step(3, "Send the report"), step(0, "Confirm the notice", true), step(2, "Book the inspection"), step(1, "Call the owner", true))).toBe("2 of 4 ticked · Next: Book the inspection");
  });

  it("says no steps are ticked rather than naming a checklist's first step", () => {
    expect(line(step(0, "Confirm the notice"), step(1, "Call the owner"))).toBe("No steps ticked in Sample PMS (0 of 2)");
  });

  it("reads past an unticked step that was left as not applying", () => {
    expect(line(step(0, "A", true), step(1, "Not applicable here"), step(2, "B", true), step(3, "C"))).toBe("2 of 4 ticked · Next: C");
  });

  it("says when every step is ticked, and has no line without steps", () => {
    expect(line(step(0, "A", true), step(1, "B", true))).toBe("2 of 2 ticked · every step ticked");
    expect(line()).toBeNull();
  });

  it("does not claim every step is ticked when the last one is and an earlier one isn't, and says how many are open", () => {
    expect(line(step(0, "A"), step(1, "B", true))).toBe("1 of 2 ticked · the last step is ticked, 1 earlier step isn't");
    expect(line(step(0, "A"), step(1, "B"), step(2, "C", true))).toBe("1 of 3 ticked · the last step is ticked, 2 earlier steps aren't");
  });

  it("names no next step when the system gives it no name", () => {
    expect(line(step(0, "A", true), step(1, null))).toBe("1 of 2 ticked");
  });
});
