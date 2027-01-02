import { describe, expect, it } from "vitest";
import { pointerMoved, type PointerSpot } from "./pointer-moved";

// The searchable picker highlights the row under the mouse, and its arrow keys
// scroll the list (PersonSelect). These walk the events a browser sends in each
// case, as the picker's rows hear them: where the pointer was, then the event.
function highlightsTaken(events: PointerSpot[]): number {
  let last: PointerSpot | null = null;
  let taken = 0;
  for (const now of events) {
    if (pointerMoved(last, now)) taken += 1;
    last = now;
  }
  return taken;
}

describe("pointerMoved", () => {
  it("leaves the highlight with the keyboard while rows scroll under a resting pointer", () => {
    // Six presses of an arrow key, each scrolling a new row under the same spot.
    const resting = { x: 500, y: 528 };
    expect(highlightsTaken(Array.from({ length: 6 }, () => ({ ...resting })))).toBe(0);
  });

  it("takes no highlight from the first event seen, wherever the pointer rests", () => {
    expect(pointerMoved(null, { x: 0, y: 0 })).toBe(false);
    expect(pointerMoved(null, { x: 500, y: 528 })).toBe(false);
  });

  it("takes the highlight once the pointer moves, along either axis", () => {
    expect(pointerMoved({ x: 500, y: 528 }, { x: 500, y: 529 })).toBe(true);
    expect(pointerMoved({ x: 500, y: 528 }, { x: 501, y: 528 })).toBe(true);
  });

  it("gives the mouse the highlight back as soon as it moves after the keyboard", () => {
    const resting = { x: 500, y: 528 };
    expect(highlightsTaken([resting, { ...resting }, { ...resting }, { x: 500, y: 560 }])).toBe(1);
  });
});
