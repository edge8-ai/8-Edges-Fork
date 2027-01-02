// When a mouse event over a list means the pointer itself moved (O1.162).
//
// A browser also sends mouse events to whatever slides under a pointer that is
// resting still, as when the arrow keys scroll a list. A list that highlights
// the row under the mouse must tell the two apart, or the resting pointer takes
// the highlight back from the keyboard on every scroll. The pointer moved only
// if it was seen before, somewhere else. The first event seen is where it
// rests: it is remembered and moves nothing, and the next real move, a pixel
// later, does.

export type PointerSpot = { x: number; y: number };

/** Whether an event at `now` is the pointer moving, given where it was last seen. */
export function pointerMoved(last: PointerSpot | null, now: PointerSpot): boolean {
  return last !== null && (last.x !== now.x || last.y !== now.y);
}
