// Server-only. Tells the approver that approved leave was cancelled by the
// person who booked it. A self-approving policy tells the approver when leave is
// booked and asks them nothing, so without this they plan around days off that
// are no longer happening. The inbox's withdrawn line covers the other
// direction: it tells the person when somebody else withdraws their leave.
import { formatDate } from "@/kernel/ui/format";
import { notify } from "@/kernel/messaging/router";
import { resolveLeaveApprover } from "./approver";

export type CancelledLeave = { requestId: string; teamMemberId: string; name: string; startDate: string; endDate: string };

/**
 * Sends the notice through the router, which holds it until working hours. It
 * carries the name and the dates only, never the leave type or the reason. A
 * client manager is not messaged: this is for Edge8's own approvers. It never
 * throws, because the leave is already cancelled by the time it runs; a notice
 * that did not go is logged.
 */
export async function tellApproverOfCancelledLeave(leave: CancelledLeave): Promise<void> {
  try {
    const approver = await resolveLeaveApprover(leave.teamMemberId);
    if (!approver || approver.kind !== "edge8") return;
    const dates =
      leave.startDate === leave.endDate
        ? formatDate(leave.startDate)
        : `${formatDate(leave.startDate)} → ${formatDate(leave.endDate)}`;
    const sent = await notify({
      kind: "time-off.cancelled",
      to: { person: approver.email },
      message: `${leave.name} cancelled their approved time off: ${dates}. No action needed.`,
      dedupeKey: `time-off:cancelled:${leave.requestId}`,
    });
    if (sent.status === "failed") console.error(`[time-off] cancel notice for ${leave.requestId} not sent:`, sent.error);
  } catch (err) {
    console.error(`[time-off] cancel notice for ${leave.requestId} not sent:`, err instanceof Error ? err.message : err);
  }
}
