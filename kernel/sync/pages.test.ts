import { describe, expect, it } from "vitest";
import { readPages } from "./pages";

const list = (n: number) => Array.from({ length: n }, (_, i) => i);
const reader = (rows: number[], asked: number[] = []) => async (skip: number, top: number) => {
  asked.push(skip);
  return rows.slice(skip, skip + top);
};

describe("readPages", () => {
  it("reads until a short page, handing each page over in order", async () => {
    const got: number[][] = [];
    const end = await readPages(reader(list(5)), { size: 2, maxPages: 10 }, (rows) => void got.push(rows));
    expect(got).toEqual([[0, 1], [2, 3], [4]]);
    expect(end).toEqual({ rows: 5, pages: 3, cutShort: false });
  });

  it("asks once more when the last page was exactly full, and hands no empty page over", async () => {
    const got: number[][] = [];
    const end = await readPages(reader(list(4)), { size: 2, maxPages: 10 }, (rows) => void got.push(rows));
    expect(got).toHaveLength(2);
    expect(end).toEqual({ rows: 4, pages: 3, cutShort: false });
  });

  it("says so when the page limit, and not the list, ended the reading", async () => {
    const asked: number[] = [];
    const end = await readPages(reader(list(9), asked), { size: 2, maxPages: 3 }, () => {});
    expect(asked).toEqual([0, 2, 4]);
    expect(end).toEqual({ rows: 6, pages: 3, cutShort: true });
  });

  it("keeps the pages already handed over when a later read fails", async () => {
    const got: number[][] = [];
    const read = async (skip: number) => {
      if (skip > 0) throw new Error("500");
      return [1, 2];
    };
    await expect(readPages(read, { size: 2, maxPages: 5 }, (rows) => void got.push(rows))).rejects.toThrow("500");
    expect(got).toEqual([[1, 2]]);
  });
});
