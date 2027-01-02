// The Time Off entity's server door (FS-01/FS-03, spec
// docs/engineering/2026-09-08-pluggable-entities-spec.md): the leave vocabulary
// and working-day arithmetic every leave screen shares, the approver
// resolution, and the balances computed from each policy's rules.
//
// Time off was a module inside team until FS-03. It became an entity because it
// is a self-contained thing a deployment may leave out: it owns its three tables,
// reaches only the kernel and company-os's door (selectStaffAssignments and
// selectTeamDirectory, for who approves a member's leave and who took it — which
// is why it sits at layer 3, above company-os), and serves two surfaces from one
// folder — the admin screens under /admin/operations/time-off and the employee's
// own page at /team/time-off. Only this file and client.ts may be imported from
// outside.
// The questions other entities ask about leave requests (A.70, ADR 0018); the
// employee's own leave filing is time-off's own since A.88.6. The raw builders in lib/reads.ts and
// lib/writes.ts are private to this entity.
export * from "./lib/leave-lookups";
export * from "./lib/approver";
export * from "./lib/leave";
// The non-working calendar the day arithmetic subtracts. Server-only: the
// browser door re-exports countWorkingDays but never this, because a client
// component receives the days it needs as a prop from its page.
export * from "./lib/holidays";
// Who is away today and the next company holidays, for the team Home (TH.1.6).
export { whoIsOut, upcomingHolidays, whoIsOutBetween, holidaysBetween } from "./lib/out-today";
export * from "./lib/time-off-view";
// Which statuses a request may become, and which surface may move it (A.7).
export * from "./lib/transitions";
// The one step that files or moves a request (A.30): the write, its approval
// and its fact on the bus together. The portal decides leave for placed staff
// through its own action, so the step is a door export. The helpers behind it
// (leave-approvals, leave-events) are deliberately not: exported, each surface
// chose which to call after its own write, and two chose wrong.
export { createLeave, LEAVE_ROW_COLUMNS, leaveRowFrom, timeOffWriter, transitionLeave } from "./lib/leave-transition";
export * from "./lib/manager-decisions";
// Balances computed from a policy's rules (plan: private-docs/workflows/private/e8/pto-policies-plan.html).
export * from "./lib/balance";
export * from "./lib/policy";
export * from "./lib/balances";
// One person's own leave request, shared by the Time Off page and the Team Portal connector.
export { requestOwnLeave, type OwnLeaveInput } from "./lib/own-leave-request";
export { ownLeaveTypes } from "./data/own-leave-types";
// Balance warnings and the manager's sign-off (recorded in the audit log).
export * from "./lib/review";
// Client component, exported here as well so server pages can render it; the
// browser-safe door re-exports it for "use client" callers.
export * from "./ui/TimeOffCalendar";
// The policy card every surface shows (server component).
export * from "./ui/PolicyCard";
export * from "./ui/HowItWorks";
// The per-person balance shelf: dates, the ledger and the leave history (server component).
export * from "./ui/LeaveShelf";
// The inboxDecisions slot (TH.11): the team Inbox's Decisions, through app/shell.ts.
export { inboxDecisions } from "./ui/InboxDecisions";
export type { InboxDecisionsSlot } from "./slots";

// This entity's lines in the office morning lists (Lark notifications plan, 2026-11-18).
export { leaveApprovalMorningLines, outThisWeekMorningLines } from "./lib/morning-lines";
