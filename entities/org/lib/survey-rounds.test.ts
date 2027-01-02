import { describe, expect, it } from "vitest";
import {
  ALL_ROUNDS,
  currentRound,
  metadataWithRounds,
  responseRound,
  responseRoundStamp,
  roundTabs,
  selectedRound,
  startRound,
  surveyRounds,
} from "./survey-rounds";

// Team Pulse ran in August and again from Mon 30 Nov 2026, and its results page
// showed both runs as one pile (T1.104). These pin how a survey's rounds are
// read, started, stamped on a response and labelled.

const r1 = { slug: "round-2026-11-30", started_at: "2026-11-29T17:00:00.000Z" };
const r2 = { slug: "round-2026-12-02", started_at: "2026-12-02T03:00:00.000Z" };

describe("surveyRounds", () => {
  it("reads no rounds from a survey that never started one", () => {
    expect(surveyRounds(null)).toEqual([]);
    expect(surveyRounds({})).toEqual([]);
    expect(surveyRounds({ rounds: "nope" })).toEqual([]);
  });

  it("orders the rounds oldest first, whatever order they were stored in", () => {
    expect(surveyRounds({ rounds: [r2, r1] }).map((r) => r.slug)).toEqual([r1.slug, r2.slug]);
  });

  it("leaves out a malformed entry instead of failing the read", () => {
    expect(surveyRounds({ rounds: [r1, { slug: "round-x" }, { slug: "x", started_at: r2.started_at }] })).toEqual([
      { slug: r1.slug, startedAt: r1.started_at },
    ]);
  });
});

describe("responseRoundStamp", () => {
  it("stamps a new response with the open round", () => {
    expect(responseRoundStamp({ rounds: [r1, r2] })).toEqual({ metadata: { round: r2.slug } });
  });

  it("adds nothing for a survey without rounds, so its responses save as before", () => {
    expect(responseRoundStamp({ other: true })).toEqual({});
  });
});

describe("responseRound", () => {
  it("reads back the round a response was stamped with", () => {
    expect(responseRound(responseRoundStamp({ rounds: [r1, r2] }).metadata)).toBe(r2.slug);
  });

  it("reads no round from metadata without one, or with one that is not a name", () => {
    for (const metadata of [null, {}, [], "round-2026-11-30", { round: "" }, { round: 3 }]) expect(responseRound(metadata)).toBeNull();
  });
});

describe("startRound", () => {
  it("names the round by the Saigon business date it starts on", () => {
    // 18:00 UTC on 1 Dec is 01:00 on 2 Dec in Saigon.
    const started = startRound([], new Date("2026-12-01T18:00:00Z"));
    expect(started).toEqual({ ok: true, rounds: [{ slug: "round-2026-12-02", startedAt: "2026-12-01T18:00:00.000Z" }] });
  });

  it("refuses a second round on the same business day, since the two would share a slug", () => {
    const rounds = surveyRounds({ rounds: [r2] });
    expect(startRound(rounds, new Date("2026-12-02T09:00:00Z"))).toEqual({ ok: false, error: "A round already started today." });
  });

  it("makes the new round the open one", () => {
    const started = startRound(surveyRounds({ rounds: [r1] }), new Date("2026-12-02T03:00:00Z"));
    expect(started.ok && currentRound(started.rounds)?.slug).toBe("round-2026-12-02");
  });
});

describe("metadataWithRounds", () => {
  it("replaces the rounds and keeps every other metadata key", () => {
    const next = metadataWithRounds({ keep: 1, rounds: [] }, surveyRounds({ rounds: [r1] }));
    expect(next).toEqual({ keep: 1, rounds: [r1] });
  });
});

// Who started a round is who hears that the next one is due (T1.104.5).
describe("a round's starter", () => {
  const by = "a0000000-0000-4000-8000-000000000001";

  it("is recorded when a round starts and survives a write and a read", () => {
    const started = startRound([], new Date("2026-12-02T03:00:00Z"), by);
    expect(started.ok && started.rounds[0]?.startedBy).toBe(by);
    const stored = metadataWithRounds({}, started.ok ? started.rounds : []);
    expect(stored).toEqual({ rounds: [{ slug: "round-2026-12-02", started_at: "2026-12-02T03:00:00.000Z", started_by: by }] });
    expect(surveyRounds(stored)[0]?.startedBy).toBe(by);
  });

  it("is left out for an admin with no person record, and for rounds stored before it was kept", () => {
    const started = startRound([], new Date("2026-12-02T03:00:00Z"), null);
    expect(started.ok && "startedBy" in started.rounds[0]!).toBe(false);
    expect(surveyRounds({ rounds: [r1] })[0]).toEqual({ slug: r1.slug, startedAt: r1.started_at });
  });

  it("is dropped, with the round kept, when it is not a person id", () => {
    expect(surveyRounds({ rounds: [{ ...r1, started_by: "someone" }] })).toEqual([{ slug: r1.slug, startedAt: r1.started_at }]);
  });
});

describe("selectedRound", () => {
  const rounds = surveyRounds({ rounds: [r1, r2] });

  it("opens on the open round", () => {
    expect(selectedRound(rounds, undefined)).toBe(r2.slug);
  });

  it("shows a past round or every response when asked", () => {
    expect(selectedRound(rounds, r1.slug)).toBe(r1.slug);
    expect(selectedRound(rounds, ALL_ROUNDS)).toBe(ALL_ROUNDS);
  });

  it("falls back to the open round for a round the survey does not have", () => {
    expect(selectedRound(rounds, "round-1999-01-01")).toBe(r2.slug);
  });

  it("shows every response on a survey without rounds", () => {
    expect(selectedRound([], undefined)).toBe(ALL_ROUNDS);
  });
});

describe("roundTabs", () => {
  it("labels the open round by its start and a past round by its span, newest first", () => {
    const tabs = roundTabs(surveyRounds({ rounds: [r1, r2] }));
    expect(tabs.map((t) => [t.key, t.label])).toEqual([
      [r2.slug, "Since 2 Dec 2026"],
      [r1.slug, "30 Nov – 2 Dec 2026"],
      [ALL_ROUNDS, "All responses"],
    ]);
    expect(tabs[0].note).toBe("This round opened Wed 2 Dec 2026. New responses join it until you start the next one.");
    expect(tabs[1].note).toBe("This round ran from Mon 30 Nov 2026 to Wed 2 Dec 2026.");
  });

  it("keeps both years on a round that crosses New Year", () => {
    const tabs = roundTabs(
      surveyRounds({ rounds: [{ slug: "round-2026-12-30", started_at: "2026-12-30T03:00:00Z" }, { slug: "round-2027-01-04", started_at: "2027-01-04T03:00:00Z" }] }),
    );
    expect(tabs[1].label).toBe("30 Dec 2026 – 4 Jan 2027");
  });

  it("offers only every response, with a hint to start one, on a survey without rounds", () => {
    expect(roundTabs([])).toEqual([
      {
        key: ALL_ROUNDS,
        label: "All responses",
        note: "This survey's responses are not split into rounds yet. Start a round to count new responses on their own.",
      },
    ]);
  });
});
