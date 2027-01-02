import { companyOs } from "@/kernel/data/supabase";
import { peopleEmails } from "@/kernel/data/people";
import { orFallback } from "@/kernel/data/read";
import { notify } from "@/kernel/messaging/router";
import { getSiteOrigin } from "@/kernel/config/site-origin";
import { recipientMayOpen } from "@/kernel/identity/may-open";
import { publish } from "@/kernel/events";

// Lark DM the assignee when a card is assigned to them (best-effort; no-ops until
// the Lark app is configured). Never notifies self-assignment, and never sends
// a link to a board the assignee may not open (AC.15, ADR 0013): the DM exists
// to point at that board, so without a page they can open there is nothing to
// send. Server-only
// (getSiteOrigin uses next/headers): import only from "use server" files, never
// from a client-reachable module.
export async function notifyBoardAssignee(
  boardId: string,
  assigneeId: string | null,
  cardTitle: string,
  byPersonId: string | null,
  // The one line of context the person handing the card over wrote (W.60).
  // Optional, because the line is an invitation and not a required field: an
  // empty handover sends exactly the message it always did.
  handoverNote?: string | null,
  // The card itself and who handed it over, so the assignment is also stated on
  // the bus for the inbox (TH.2). Optional while every caller learns to pass it;
  // without it only the DM goes, exactly as before.
  about?: { taskId: string; actorName?: string | null },
): Promise<void> {
  if (!assigneeId || assigneeId === byPersonId) return;
  try {
    const [{ data: board }, people] = await Promise.all([
      companyOs.from("boards").select("slug, name").eq("id", boardId).maybeSingle(),
      // A failed read costs the DM alone: the inbox line below still goes.
      orFallback(peopleEmails([assigneeId]), "[boards] the assignee's address", new Map()),
    ]);
    const email = people.get(assigneeId)?.email;
    const slug = (board as { slug: string } | null)?.slug;
    const name = (board as { name: string } | null)?.name ?? "a board";
    // The fact goes on the bus before the DM, and whether or not the person has
    // an address: the inbox is where they can always find it again.
    if (about && slug) {
      await publish("board.card.assigned", {
        taskId: about.taskId,
        boardSlug: slug,
        title: cardTitle,
        note: handoverNote?.trim() || null,
        ...(about.actorName ? { actorName: about.actorName } : {}),
        assigneeId,
        actorPersonId: byPersonId,
      });
    }
    if (!email || !slug) return;
    const path = `/team/boards/${slug}`;
    if (!(await recipientMayOpen(assigneeId))(path)) return;
    const url = `${await getSiteOrigin()}${path}`;
    // The note goes between the fact and the link, because the fact is what
    // the message is and the note is why it matters to the reader. Without one
    // the DM is byte-for-byte what it has always been.
    const note = handoverNote?.trim();
    const context = note ? `\n\n${note}` : "";
    // Through the notification router (Z.20): an assignment made in the
    // evening, by a teammate or by the meeting-cards chain, reaches the
    // assignee at 09:00 on the next working day (CLAUDE.md, "Working hours").
    // The key is unique per assignment, because each one is news.
    const result = await notify({
      kind: "boards.card-assigned",
      to: { person: email },
      message: `You were assigned "${cardTitle}" on the ${name} board.${context}\n${url}`,
      subject: `Assigned: ${cardTitle}`,
      dedupeKey: `boards:card-assigned:${about?.taskId ?? boardId}:${assigneeId}:${Date.now()}`,
      category: "workboard",
    });
    if (result.status === "failed") console.error(`[boards] assignee notify failed: ${result.error}`);
  } catch (err) {
    console.error("[boards] assignee notify failed", err);
  }
}
