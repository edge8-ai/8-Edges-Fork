// The reimbursements entity's server door: claims, their checking and approval,
// and the payment runs that pay them back (CONTEXT.md, "Reimbursements"). It is
// its own entity, apart from Finance, because a claim names a trip and Retreats
// already depends on Finance.
//
// What other code may reach today is deliberately small. The lifecycle module
// (lib/claim-lifecycle.ts) moves every claim, and only this entity's own pages
// and crons call it; the helpers behind a transition are not exported, because
// exporting them is how time-off's surfaces came to pick wrong (A.30).

// Cross-entity reads of this entity's tables (design §2.2): thin helpers that
// hand back the builder, as every entity's reads.ts does.
export * from "./lib/reads";
// The owner's own claims, each with its status line: the team assistant's
// my_reimbursements tool reads the same list My claims shows.
export { listMyClaims } from "./lib/my-claims";
// The Leaver role and its landing (O1.159): someone who left the team and is
// still owed a claim, registered by the composition root (app/access.ts).
export { accessContributions } from "./lib/access-contributions";
// The owner's claim steps the Team Portal connector takes for them (MCP).
export { addReceiptToOwnQueue, approveClaimAsApprover, submitOwnClaim, CONNECTOR_RECEIPT_MAX_BYTES } from "./lib/connector-claims";
// The TripCostPanel page slot (app/shell.ts, RB.12): a trip's paid claims on
// retreats' event P&L, provided when this entity is installed, so retreats
// never names it.
export { TripCostPanel } from "./ui/TripCostPanel";
// The HomeClaims page slot (app/shell.ts): what waits on the viewer in
// reimbursements, on team's Home, front and center (Dave, 2026-10-12).
export { HomeClaims } from "./ui/HomeClaims";
// The two slots' types (slots.ts, ADR 0026), for the pages that take them.
export type { HomeClaimsSlot, TripCostSlot } from "./slots";
// The buyer a Vietnamese red invoice must name, read from org's legal
// entities (decision 8): the claim pages show it, and RB.9's receipt reading
// checks an invoice against it. Exported here so the door graph reaches org,
// and the manifest's `requires` says so (check:requires).
export { readRedInvoiceBuyer } from "./lib/red-invoice-buyer";
// Admin Home's Check and Approve buttons (AH.5): the two queues, for each
// claim's amount and the mark a decision must hand back, and the deciders'
// own actions, each asking for its own permission first. Home's route hands
// them to its rows, so company-os never names this entity.
export { listClaimsToApprove, listClaimsToCheck, type ClaimToCheck } from "./lib/check-queue";
// What the next payment run would pay, as one total (the connector's Operations tools, OC.2).
export { readToPay } from "./lib/to-pay";
export { approverDecides, decideClaim } from "./lib/decision-actions";

// This entity's lines in the office morning lists (Lark notifications plan, 2026-11-18).
export { claimMorningLines } from "./lib/morning-lines";
