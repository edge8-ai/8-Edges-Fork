import { describe, expect, it } from "vitest";
import { comparePiles, confirmGone, goneKeys, type Held } from "./compare";

const cutoff = new Date("2030-05-19T22:20:00Z");
const startedAt = new Date("2030-05-20T03:00:00Z");
const OLD = "2030-03-18T14:00:00+00:00";

const theirs = new Map<string, string | null>([
  ["A1", "2030-03-19T02:00:00.1+00:00"], // never fetched, old           -> missing
  ["A2", "2030-05-20T01:00:00+00:00"], // never fetched, after the cutoff -> pending
  ["B1", "2030-03-19T05:00:00.9+00:00"], // ours is older, old           -> stale
  ["B2", "2030-05-20T02:00:00+00:00"], // ours is older, after the cutoff -> pending
  ["B3", "2030-03-06T00:00:00.123+00:00"], // same second, other spelling -> fine
  ["B4", "2030-03-06T00:00:00+00:00"], // ours is newer                  -> fine
  ["B5", "2030-03-06T00:00:00+00:00"], // ours has no timestamp          -> stale
]);
const ours = new Map<string, Held>([
  ["B1", { modifiedAt: "2030-03-17T14:00:00+00:00", writtenAt: OLD }],
  ["B2", { modifiedAt: "2030-05-18T00:00:00+00:00", writtenAt: "2030-05-18T20:00:00+00:00" }],
  ["B3", { modifiedAt: "2030-03-06 00:00:00.123+00", writtenAt: OLD }],
  ["B4", { modifiedAt: "2030-03-07T00:00:00+00:00", writtenAt: OLD }],
  ["B5", { modifiedAt: null, writtenAt: OLD }],
  ["C1", { modifiedAt: "2029-02-01T00:00:00+00:00", writtenAt: OLD }], // they dropped it -> gone
  ["C2", { modifiedAt: "2030-05-20T03:30:00+00:00", writtenAt: "2030-05-20T03:40:00+00:00" }], // written after the reading began -> not gone
]);

describe("comparePiles", () => {
  it("sorts the difference between the two sides", () => {
    expect(comparePiles(theirs, ours, { cutoff, startedAt })).toEqual({
      missing: ["A1"],
      stale: ["B1", "B5"],
      pending: ["A2", "B2"],
      gone: ["C1"],
      marked: [],
    });
  });

  it("calls nothing pending when there is no mark: no later run will fetch it", () => {
    const piles = comparePiles(theirs, ours, { cutoff: null, startedAt });
    expect(piles.pending).toEqual([]);
    expect(piles.missing).toEqual(["A1", "A2"]);
  });

  it("knows a row marked gone before, and calls it stale once they list it again", () => {
    const marks = comparePiles(
      new Map([["D2", "2030-03-06T00:00:00+00:00"]]),
      new Map<string, Held>([
        ["D1", { modifiedAt: "2029-02-01T00:00:00+00:00", writtenAt: OLD, goneAt: "2030-05-21T02:40:00+00:00" }],
        ["D2", { modifiedAt: "2030-03-06T00:00:00+00:00", writtenAt: OLD, goneAt: "2030-05-21T02:40:00+00:00" }],
        ["D3", { modifiedAt: "2029-03-01T00:00:00+00:00", writtenAt: OLD, goneAt: null }],
      ]),
      { cutoff, startedAt },
    );
    expect(marks).toEqual({ missing: [], stale: ["D2"], pending: [], gone: ["D3"], marked: ["D1"] });
  });
});

describe("goneKeys", () => {
  it("counts a row nobody can date as gone, and leaves one written in the starting second for the next run", () => {
    const held = new Map([
      ["never", { writtenAt: null }],
      ["same-second", { writtenAt: "2030-05-20T03:00:00.200Z" }],
    ]);
    expect(goneKeys(new Set(), held, new Date("2030-05-20T03:00:00.100Z"))).toEqual(["never"]);
  });
});

describe("confirmGone", () => {
  const limits = { batchSize: 2, limit: 10 };

  it("keeps only the keys absent from the second answer too, asking in batches", async () => {
    const asked: string[][] = [];
    const again = await confirmGone(["A1", "B1", "B2"], async (batch) => {
      asked.push(batch);
      return batch.filter((key) => key === "B2");
    }, limits);
    expect(again).toEqual({ ok: true, gone: ["A1", "B1"] });
    expect(asked).toEqual([["A1", "B1"], ["B2"]]);
  });

  it("asks nothing for an empty list, and refuses one over the limit without asking", async () => {
    let asked = 0;
    const ask = async () => { asked += 1; return []; };
    expect(await confirmGone([], ask, limits)).toEqual({ ok: true, gone: [] });
    expect(await confirmGone(["1", "2", "3"], ask, { batchSize: 2, limit: 2 })).toMatchObject({ ok: false, error: expect.stringContaining("over the limit of 2") });
    expect(asked).toBe(0);
  });

  it("raises a failed second ask: no answer is not absence", async () => {
    await expect(confirmGone(["A1"], async () => { throw new Error("429"); }, limits)).rejects.toThrow("429");
  });
});
