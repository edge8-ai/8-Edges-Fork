import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { companyOs } from "@/kernel/data/supabase";
import type { Tables } from "@/kernel/data/supabase/database.types";
import { DONE_STATUS, OPEN_STATUS, SET_ASIDE_STATUS } from "../lib/card-stage";

// What an entity that keeps cards in step with its own records asks of a board, by the subject each
// card is linked to. The subject types are the caller's own words, so they arrive as arguments and
// boards never depends on whoever asks. Every read here raises on failure and reads every page, so a
// caller that closes the cards it cannot find never closes one it was not shown.

type Card<K extends keyof Tables<{ schema: "company_os" }, "tasks">> = Pick<Tables<{ schema: "company_os" }, "tasks">, K>;

/** A set of subject types that share a prefix, without one of them: `{ prefix: "property:", except: "property:must" }`. */
type SubjectFamily = { prefix: string; except: string };

/** The open card a subject has on a board, or null. */
export async function openCardOfSubject(boardId: string, subjectType: string, subjectId: string): Promise<string | null> {
  const rows = mustRows(
    await companyOs
      .from("tasks")
      .select("id")
      .eq("board_id", boardId)
      .eq("subject_type", subjectType)
      .eq("subject_id", subjectId)
      .eq("status", OPEN_STATUS)
      .is("archived_at", null)
      .limit(1),
    "[boards] a subject's open card",
  );
  return rows[0]?.id ?? null;
}

/** The open cards on a board of one family of subjects, oldest first. */
export function openCardsOfFamily(boardId: string, family: SubjectFamily) {
  return mustPages<Card<"id" | "subject_type" | "subject_id" | "due_date" | "metadata" | "created_at">>("[boards] a family's open cards", (from, to) =>
    companyOs
      .from("tasks")
      .select("id, subject_type, subject_id, due_date, metadata, created_at")
      .eq("board_id", boardId)
      .filter("subject_type", "like", `${family.prefix}%`)
      .neq("subject_type", family.except)
      .eq("status", OPEN_STATUS)
      .is("archived_at", null)
      .order("created_at")
      .order("id")
      .range(from, to),
  );
}

/** Which of these subjects have an open card of that family on a board. */
export function openSubjectsOfFamily(boardId: string, family: SubjectFamily, subjectIds: readonly string[]) {
  return mustPagesIn<Card<"subject_type" | "subject_id">>(subjectIds, "[boards] which subjects have an open card", (slice, from, to) =>
    companyOs
      .from("tasks")
      .select("subject_type, subject_id")
      .eq("board_id", boardId)
      .filter("subject_type", "like", `${family.prefix}%`)
      .neq("subject_type", family.except)
      .in("subject_id", slice)
      .eq("status", OPEN_STATUS)
      .is("archived_at", null)
      .order("id")
      .range(from, to),
  );
}

/** The open cards on a board of one subject type, oldest first. */
export function openCardsOfType(boardId: string, subjectType: string) {
  return mustPages<Card<"id" | "subject_id" | "due_date" | "assignee_id" | "metadata">>("[boards] a subject type's open cards", (from, to) =>
    companyOs
      .from("tasks")
      .select("id, subject_id, due_date, assignee_id, metadata")
      .eq("board_id", boardId)
      .eq("subject_type", subjectType)
      .eq("status", OPEN_STATUS)
      .is("archived_at", null)
      .order("created_at")
      .order("id")
      .range(from, to),
  );
}

/** The cards of these subjects that are in Done or set aside, a subject's newest first. */
export function closedCardsOfSubjects(boardId: string, subjectType: string, subjectIds: readonly string[]) {
  return mustPagesIn<Card<"id" | "subject_id" | "status" | "assignee_id" | "completed_at" | "metadata">>(subjectIds, "[boards] subjects' closed cards", (slice, from, to) =>
    companyOs
      .from("tasks")
      .select("id, subject_id, status, assignee_id, completed_at, metadata")
      .eq("board_id", boardId)
      .eq("subject_type", subjectType)
      .in("status", [DONE_STATUS, SET_ASIDE_STATUS])
      .in("subject_id", slice)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

/** The cards of these subjects on a board whatever their stage, and where each sits. */
export function liveCardsOfSubjectsOnBoard(boardId: string, subjectType: string, subjectIds: readonly string[]) {
  return mustPagesIn<Card<"id" | "subject_id" | "status" | "board_column_id" | "completed_at" | "metadata">>(subjectIds, "[boards] subjects' cards on a board", (slice, from, to) =>
    companyOs
      .from("tasks")
      .select("id, subject_id, status, board_column_id, completed_at, metadata")
      .eq("board_id", boardId)
      .eq("subject_type", subjectType)
      .in("subject_id", slice)
      .is("archived_at", null)
      .order("id")
      .range(from, to),
  );
}

/** The cards on a board of one subject type that reached Done at or after `sinceIso`, an instant. */
export function doneCardsOfTypeSince(boardId: string, subjectType: string, sinceIso: string) {
  return mustPages<Card<"id" | "subject_id" | "due_date" | "metadata">>("[boards] a subject type's cards done since", (from, to) =>
    companyOs
      .from("tasks")
      .select("id, subject_id, due_date, metadata")
      .eq("board_id", boardId)
      .eq("subject_type", subjectType)
      .eq("status", DONE_STATUS)
      .gte("completed_at", sinceIso)
      .is("archived_at", null)
      .order("id")
      .range(from, to),
  );
}

/** One card with its board, its stage and what it is linked to, or null when there is no such card. */
export async function linkedCard(taskId: string) {
  const rows = mustRows(await companyOs.from("tasks").select("id, board_id, status, subject_id, metadata").eq("id", taskId).limit(1), "[boards] a card and its subject");
  return rows[0] ?? null;
}
