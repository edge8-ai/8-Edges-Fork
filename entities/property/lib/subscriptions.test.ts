import { expect, it, vi } from "vitest";

const { subscribe, onMustCardCompleted } = vi.hoisted(() => ({ subscribe: vi.fn(), onMustCardCompleted: vi.fn() }));
vi.mock("@/kernel/events", () => ({ subscribe }));
vi.mock("../data/must-card-sent", () => ({ onMustCardCompleted }));

import { subscriptions } from "./subscriptions";

it("listens for a card reaching Done, and only once the app registers it", () => {
  expect(subscribe).not.toHaveBeenCalled();
  subscriptions();
  expect(subscribe.mock.calls).toEqual([["property", "board.card.completed", onMustCardCompleted]]);
});
