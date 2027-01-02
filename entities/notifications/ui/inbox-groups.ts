// How "What lands here" lays out the kinds (TH.2, as the TH.8 canvas drew it
// for TH.8.3): four groups a person reads in a breath, the asks from teammates
// first. A row may stand for several kinds that a person thinks of as one
// thing ("Someone else finishes, sets aside or ticks a subtask on your card"),
// and its switch turns all of them on or off together. Every kind sits in
// exactly one row; kinds.test.ts holds that.
import type { NotificationKind } from "@/entities/notifications/lib/kinds";

export type PrefRow = { label: string; kinds: readonly NotificationKind[] };

export const NOTIFICATION_GROUPS: readonly { name: string; rows: readonly PrefRow[] }[] = [
  {
    name: "Asks from teammates",
    rows: [
      { label: "Someone assigns you a card", kinds: ["card.assigned"] },
      { label: "Someone @mentions you", kinds: ["card.mentioned"] },
      { label: "Something waits for your approval: time off, a claim, an agreement", kinds: ["approval.waiting"] },
      { label: "Someone replies to your comment", kinds: ["card.replied"] },
      { label: "A blocker is handed to you", kinds: ["blocker.handed"] },
      { label: "Someone comments on a card you own", kinds: ["card.commented"] },
    ],
  },
  {
    name: "Your cards",
    rows: [
      { label: "A card of yours is due tomorrow, or past its date", kinds: ["card.due_tomorrow"] },
      { label: "Someone else finishes, sets aside or ticks a subtask on your card", kinds: ["card.completed", "card.set_aside", "subtask.done"] },
    ],
  },
  {
    name: "Coaching, reviews, training and asks",
    rows: [
      { label: "Your 1-1 is booked, moved or its prep is ready", kinds: ["coaching.one_on_one"] },
      { label: "A review needs your part", kinds: ["review.needs_you"] },
      { label: "A client review you opened moves on: a part is sent, or the skip-manager has marked everyone", kinds: ["review.part_sent"] },
      { label: "A survey you run is due for its next round", kinds: ["survey.round_due"] },
      {
        label: "Trainings put on your record, their sessions, homework, notes and recaps",
        kinds: [
          "training.put_on_record",
          "training.prep_ready",
          "training.session_today",
          "training.homework_due",
          "training.note_updated",
          "training.recap_ready",
          "training.recap_published",
          "training.weekly_recap_waiting",
          "training.weekly_recap_held",
        ],
      },
      // AK.6. An ask made of you is always on (no switch, like an assignment);
      // a thanks can be muted. Lark is the one switch above, not a row here.
      { label: "Someone asks you something", kinds: ["quest.called"] },
      { label: "Someone thanks you for an answer", kinds: ["quest.reacted"] },
    ],
  },
  {
    // Named for what its rows hold: thanks and sparks, the person's own leave
    // and claims decided, and news of the company (hires, deals, invoices, and
    // since I2.299.5 someone joining through a join link).
    name: "Kudos, sparks, your requests and company news",
    rows: [
      { label: "Kudos, sparks built on or picked up", kinds: ["kudos.received", "idea.built", "idea.picked_up", "idea.shipped", "idea.set_aside"] },
      { label: "Your leave and claims are decided or paid", kinds: ["leave.approved", "leave.withdrawn", "claim.decided", "claim.paid"] },
      { label: "Hires, deals won, invoices paid", kinds: ["hire.made", "deal.won", "invoice.paid"] },
      { label: "Someone joins the team through a join link", kinds: ["access.joined_by_link"] },
    ],
  },
];
