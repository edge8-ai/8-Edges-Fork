import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import type { TeamActor } from "@/kernel/identity/team-auth";

// Which group sessions count as somebody's own: those that recorded their full
// or preferred name. The people read also carries a display name, and it must
// not widen the match.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("./noticed", () => ({ getNoticedFor: async () => [] }));
vi.mock("@/entities/crm", () => ({
  groupCoachingSessions: async () => ({
    data: [
      { id: "s-full", title: "Full", started_at: "2026-11-03T02:00:00Z", metadata: { speakers: ["Jordan Example"] } },
      { id: "s-preferred", title: "Preferred", started_at: "2026-11-02T02:00:00Z", metadata: { speakers: ["Jojo"] } },
      { id: "s-display", title: "Display", started_at: "2026-11-01T02:00:00Z", metadata: { speakers: ["Captain"] } },
    ],
    error: null,
  }),
}));

const { getTimelineExtras } = await import("./my-timeline");
const sessions = async () => (await getTimelineExtras({ personId: "p1" } as TeamActor, "prof-1")).map((e) => (e.kind === "session" ? e.sessionId : e.kind));

beforeEach(resetFake);

describe("getTimelineExtras", () => {
  it("matches sessions on the full and preferred name, never on the display name", async () => {
    script("people", { data: [{ id: "p1", display_name: "Captain", preferred_name: "Jojo", full_name: "Jordan Example" }] });
    expect(await sessions()).toEqual(["s-full", "s-preferred"]);
  });

  it("shows a timeline without sessions, and logs, when the names cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    script("people", { error: { message: "timeout" } });
    expect(await sessions()).toEqual([]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
