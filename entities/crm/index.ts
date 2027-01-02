// The crm entity's server door. Deals, leads and inquiries, the meetings and call transcripts behind them, and the pipeline they move through.
//
// Its screens still live where they were and move here in a later slice; what
// moved first is ownership of the tables and the writers that touch them,
// because an entity that owns its data is the unit a deployment installs.
// The questions and commands other entities put to crm's tables (A.63). The
// raw table helpers in lib/reads.ts and lib/writes.ts stay private to crm: a
// caller asks a named question and never chooses crm's columns or filters.
export * from "./lib/meeting-records";
export * from "./lib/linked-meetings";
export * from "./lib/group-sessions";
export * from "./lib/client-meeting-notes";
export * from "./lib/call-transcripts";
export * from "./lib/deals";
// Admin Home's Logged and Snooze on a deal (AH.5), guarded by crm.pipeline.
export { logFollowUp } from "./lib/follow-up-actions";
// What each campaign brought in, for Marketing's "Ideas that pulled" (MK.1).
export { campaignOutcomes } from "./lib/revenue-metrics/campaign-outcomes";
export * from "./lib/leads";
// The three lists behind the weekly personal emails: warm, gone cold, everyone else (PR 2).
export * from "./lib/lead-temperature";
export * from "./lib/pipelines";
export * from "./lib/inquiries";
export * from "./lib/deal-stage";
// Agreements Edge8 signs with a client, an employee, a contractor or a vendor (E-signature, AG.1).
export * from "./lib/agreements";
export * from "./lib/agreement-documents";
export * from "./lib/agreement-prepare";
export * from "./lib/agreement-signing";
export { AgreementDocumentView } from "./ui/AgreementDocumentView";
export { SignAgreementForm } from "./ui/SignAgreementForm";
// The crm module moved here whole (RS-04).
export * from "./lib/affiliates";
export { countEightEdgesInstalls } from "./lib/installs";
export * from "./lib/call-analysis";
export * from "./lib/calls";
export * from "./lib/companies";
export * from "./lib/company-enums";
export * from "./lib/company-hub";
export * from "./lib/company-summary";
export * from "./lib/contacts";
export * from "./lib/contacts-summary";
export * from "./lib/invoices";
export * from "./lib/lead-stats";
export * from "./lib/meetings";
export * from "./lib/people-options";
export * from "./lib/people-sensitive";
export * from "./lib/portal";
export * from "./lib/portal-status";
export * from "./ui/CompanyRow";
export * from "./ui/CompanyDocuments";
export * from "./ui/InvitePortalButton";
// The Clients list's active/inactive view flag. A server component shared with
// the settings assume screen, so it sits in ui/ rather than in a route folder.
export * from "./ui/ClientsActiveToggle";
export * from "./ui/MeetingsTable";
export * from "./ui/PersonSelect";
export * from "./ui/SensitiveDetails";
export * from "./lib/sprint-extract";
// The lead journey and the account stage bumps, and the
// archive/restore/guarded-delete dispatcher for the archivable records. Both
// moved out of company-os with RS-04: every table they touch is a CRM table or
// a kernel one, and the screens that call them are CRM screens.
export * from "./lib/lifecycle";
export { isDiscoveryCall, recordScheduledDiscoveryCall } from "./lib/scheduled-discovery-call";
export {
  archiveCancelledCalendarMeetings,
  fileCalendarMeeting,
  guestFacts,
} from "./lib/calendar-meetings";
export { foldCalendarMeetings } from "./lib/calendar-meeting-folds";
// What the composition root registers when this entity is installed: the paid
// invoice that makes an account a customer (S.2).
export { subscriptions } from "./lib/subscriptions";
export * from "./lib/mutations";
// The assume-identity control the settings screen renders.
export * from "./lib/assume-actions";
// The shared portal invite/resend/revoke engine and the self-serve sign-in mails.
export * from "./lib/portal-invite";
// The meetings panel a client hub renders; crm owns meetings (R.2).
export { MeetingsPanel } from "./ui/MeetingsPanel";
// What this entity answers the global search with (S.1); app/search.ts composes it.
export { searchContributions } from "./lib/search";
// Who may see every client's money and contacts, for screens elsewhere that show them.
export { seesEveryClient } from "./lib/client-visibility";
// The proposal chain's watchdog invariant (Z.10): the automation watchdog runs it.
export { salesCallsHaveProposals } from "./lib/proposal-invariant";
// The inquiry-to-lead chain (Z.11): the contact route's hand-off and the spam
// gate it runs first, and the chain's watchdog invariant (Z.15.9).
export { openInquiryRun } from "./lib/inquiry-chain";
export { looksSpammy } from "./lib/inquiry-screen";
export { inquiriesReachedTheChain } from "./lib/inquiry-invariant";
// The sprintMeetings slot (slots.ts): boards' sprint page's meeting picker and
// the brief drafted from the attached meeting.
export { sprintMeetings } from "./lib/sprint-meetings";
export type { SprintMeetingsSlot } from "./slots";
// Moving a deal between stages, closing it won or lost included, for a caller
// with no browser: the Edge8 connector's Revenue tools (OC.4). The deal page's
// action runs the same function after its guard.
export { LOST_REASONS, moveDealToStage } from "./lib/deal-close";
// The deals of one pipeline, for the module that sells on it (I2.320): it keeps
// what is its own beside each deal, and asks crm to write the deal itself, so
// the stage log, the lead and a win follow whoever moved it.
export {
  createPipeline,
  dealOnPipeline,
  dealsOnPipeline,
  dealsOnPipelineByIds,
  handOverDeals,
  moveDealOnPipeline,
  movesOfDeals,
  pipelineWithStages,
  removeNewDeal,
  setDealOwnerOnPipeline,
  setDealSourceOnPipeline,
  type PipelineDeal,
} from "./data/pipeline-deals";

// This entity's lines in the office morning lists (Lark notifications plan, 2026-11-18).
export { salesMorningLines } from "./lib/morning-lines";
