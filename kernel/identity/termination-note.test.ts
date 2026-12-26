import { describe, expect, it } from "vitest";
import { parseTerminationNote, TERMINATION_NOTE_MAX } from "./termination-note";

// The limit is the database check's (team_members_termination_note_length):
// char_length counts code points, so the form counts them the same way.
describe("parseTerminationNote", () => {
  it("trims the comment and saves an empty one as null", () => {
    expect(parseTerminationNote("  Left for a startup. ")).toEqual({ ok: true, value: "Left for a startup." });
    expect(parseTerminationNote("   ")).toEqual({ ok: true, value: null });
    expect(parseTerminationNote(null)).toEqual({ ok: true, value: null });
  });

  it("takes exactly the limit and refuses one character more", () => {
    expect(TERMINATION_NOTE_MAX).toBe(2000);
    expect(parseTerminationNote("a".repeat(2000))).toEqual({ ok: true, value: "a".repeat(2000) });
    expect(parseTerminationNote("a".repeat(2001)).ok).toBe(false);
  });

  it("counts an emoji once, as Postgres does, though JavaScript holds it as two units", () => {
    const note = "🙂".repeat(2000);
    expect(note.length).toBe(4000);
    expect(parseTerminationNote(note)).toEqual({ ok: true, value: note });
    expect(parseTerminationNote(note + "🙂").ok).toBe(false);
  });
});
