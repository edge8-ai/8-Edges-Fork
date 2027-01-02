// What the composition root registers when property is installed: a must do's card a person moves to
// Done is asked about in the property system (data/must-card-sent.ts). app/events.ts calls this;
// nothing else does.
import { subscribe } from "@/kernel/events";
import { onMustCardCompleted } from "../data/must-card-sent";

export function subscriptions(): void {
  subscribe("property", "board.card.completed", onMustCardCompleted);
}
