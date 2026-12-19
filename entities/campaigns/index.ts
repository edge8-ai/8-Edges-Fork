// The campaigns entity's server door. Email campaigns and the marketing content they carry: broadcasts, the blog, the weekly letter and the books.
//
// Its screens still live where they were and move here in a later slice; what
// moved first is ownership of the tables and the writers that touch them,
// because an entity that owns its data is the unit a deployment installs.
// What company-os's Resend webhook and broadcast recap ask of the email tables,
// and the writes they make (A.70, ADR 0018). The raw builders in lib/reads.ts
// are private to this entity; lib/writes.ts, whose writers only company-os
// called, is gone.
export * from "./lib/email-tracking";
// What the composition root registers when this entity is installed: the
// Revenue board's moves, carried back to the content calendar.
export { subscriptions } from "./lib/subscriptions";
// The campaigns module moved here whole (RS-08).
export * from "./lib/ai/brand-writer";
export * from "./lib/ai/campaign-seo";
export * from "./lib/ai/entry-copy";
export * from "./lib/blog-publish";
export * from "./lib/books";
export * from "./lib/brand-profiles";
export * from "./lib/brand-sites";
export * from "./lib/broadcasts";
export * from "./lib/exhibits";
export * from "./lib/markdown";
export * from "./lib/marketing";
export * from "./lib/marketing-calendar";
export * from "./lib/marketing-campaigns";
export * from "./lib/marketing-engine";
export * from "./lib/marketing-images";
export { PUBLISH_EDITOR_PROMPT } from "./lib/publish-editor/publish-editor.prompt";
export * from "./lib/publish-editor/tools";
export * from "./lib/seo";
export * from "./lib/style-catalogues";
export * from "./lib/writer/advance";
export * from "./lib/writer/steps";
// Admin Home's Publish and Reject on a writer draft (AH.5): the version the
// approval is for, and the two actions, each asking campaigns.marketing first.
export { publishApprovalView } from "./lib/writer/publish-approval";
export { publishWriterDraft, rejectWriterDraft } from "./lib/writer/actions";
// Revenue today's personal emails to approve (RT.1): the waiting drafts, and
// Approve and Skip, each asking campaigns.marketing first.
export { messagesAwaitingApproval } from "./lib/personal/data";
export { approveMessage, cancelMessage } from "./lib/personal/message-actions";
// The approval itself, for the Edge8 connector's held send (OC.4).
export { approveMessageAs } from "./lib/personal/approve";
// Posting to a Facebook Page we own, for the Edge8 connector's held post_to_facebook.
export { facebookBrandId, facebookEntryImages, facebookEntryProblem, publishFacebookPost } from "./lib/facebook-post";
export * from "./lib/broadcast-report";
export * from "./lib/ai/marketing-recap";
// The public blog reader and the marketing-email renderer moved here from site
// (RS-08): both are about marketing_content and broadcasts, which this entity
// owns, and site importing them the other way made the two mutually dependent.
export * from "./lib/blog";
// The post shape the blog is written in; the Team Home's reading list reads it
// through this door.
export { type PostMeta } from "./lib/postData";
export * from "./lib/marketing-email";
export * from "./lib/marketing-email-utm";
export * from "./lib/marketing-email-blocks";

// The automation watchdog's check on the weekly letter (Z.15.6).
export { letterReachedReady } from "./lib/letter/letter-invariant";

// This entity's lines in the office morning lists (Lark notifications plan, 2026-11-18).
export { linkedInImporterEmail, linkedInImportedThrough, marketingMorningLines, marketingWeekSections, weekOnWeek } from "./lib/morning-lines";
