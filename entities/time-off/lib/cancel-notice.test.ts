import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ notify: vi.fn(), resolveLeaveApprover: vi.fn() }));
vi.mock("@/kernel/messaging/router", () => ({ notify: m.notify }));
vi.mock("./approver", () => ({ resolveLeaveApprover: m.resolveLeaveApprover }));

import { tellApproverOfCancelledLeave } from "./cancel-notice";

const leave = { requestId: "req-1", teamMemberId: "tm-1", name: "Dana Lee", startDate: "2027-01-05", endDate: "2027-01-06" };
const approver = { kind: "edge8", personId: "p-2", email: "lead@example.com", displayName: "Lead", companyId: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.resolveLeaveApprover.mockResolvedValue(approver);
  m.notify.mockResolvedValue({ status: "sent" });
});

describe("tellApproverOfCancelledLeave", () => {
  it("sends the approver the name and the dates, once per request", async () => {
    await tellApproverOfCancelledLeave(leave);
    expect(m.notify).toHaveBeenCalledTimes(1);
    expect(m.notify.mock.calls[0][0]).toMatchObject({ kind: "time-off.cancelled", to: { person: "lead@example.com" }, dedupeKey: "time-off:cancelled:req-1" });
    expect(m.notify.mock.calls[0][0].message).toMatch(/^Dana Lee cancelled their approved time off: .+ → .+\. No action needed\.$/);
  });

  it("messages nobody when there is no approver, or the approver is a client's manager", async () => {
    m.resolveLeaveApprover.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...approver, kind: "client", companyId: "co-1" });
    await tellApproverOfCancelledLeave(leave);
    await tellApproverOfCancelledLeave(leave);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("logs a notice that did not go, and never throws", async () => {
    m.notify.mockResolvedValueOnce({ status: "failed", error: "no Lark account" });
    await expect(tellApproverOfCancelledLeave(leave)).resolves.toBeUndefined();
    m.resolveLeaveApprover.mockRejectedValueOnce(new Error("boom"));
    await expect(tellApproverOfCancelledLeave(leave)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
