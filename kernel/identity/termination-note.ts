import { z } from "zod";

// The free-text comment beside team_members.termination_reason. Two screens
// write it, each behind its own guard: Talent -> Onboarding ("Who we lost")
// and the team record. Both read the limit from here, and the limit matches the
// database check team_members_termination_note_length (20261219090000), so the
// form refuses what the database would.
export const TERMINATION_NOTE_MAX = 2000;

const TOO_LONG = "Keep the comment to 2,000 characters or fewer.";
// The schema only bounds the string JavaScript holds; the real limit is counted below.
const noteSchema = z.string().max(TERMINATION_NOTE_MAX * 4);

/**
 * Reads a comment as typed into either form: trimmed, empty saved as null, and
 * refused past the limit. The limit counts characters as Postgres does
 * (code points), so an emoji counts once, as char_length counts it.
 */
export function parseTerminationNote(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const parsed = noteSchema.nullable().safeParse(raw ?? null);
  if (!parsed.success) return { ok: false, error: TOO_LONG };
  const value = (parsed.data ?? "").trim();
  if (!value) return { ok: true, value: null };
  if ([...value].length > TERMINATION_NOTE_MAX) {
    return { ok: false, error: TOO_LONG };
  }
  return { ok: true, value };
}
