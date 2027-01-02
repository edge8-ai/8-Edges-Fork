import { describe, expect, it } from "vitest";
import { questionFigures } from "./survey-figures";

// One survey question's figures, worked out by hand. The results page's
// question card and the export's summary sheet both draw these (O1.157.2), so
// the screen and the file cannot disagree.

describe("questionFigures", () => {
  describe("a rating", () => {
    it("gives the average, the number of answers and each score's count and share", () => {
      expect(questionFigures({ type: "rating", config: null }, [5, 4, 4, 2])).toEqual({
        kind: "rating",
        answers: 4,
        average: 3.75,
        nps: null,
        rows: [
          { label: "1", count: 0, share: 0 },
          { label: "2", count: 1, share: 0.25 },
          { label: "3", count: 0, share: 0 },
          { label: "4", count: 2, share: 0.5 },
          { label: "5", count: 1, share: 0.25 },
        ],
      });
    });

    it("lists every score on the question's own scale", () => {
      const figures = questionFigures({ type: "rating", config: { min: 1, max: 7 } }, [7]);
      expect(figures.kind === "rating" && figures.rows.map((r) => r.label)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    });

    it("averages only the numbers, so a stray non-number answer neither counts nor drags the average", () => {
      expect(questionFigures({ type: "rating", config: null }, [4, "four", 2])).toMatchObject({ answers: 2, average: 3 });
    });

    it("counts a score off the scale toward the average without giving it a row", () => {
      const figures = questionFigures({ type: "rating", config: null }, [5, 9]);
      expect(figures).toMatchObject({ answers: 2, average: 7 });
      expect(figures.kind === "rating" && figures.rows.map((r) => [r.label, r.count])).toEqual([["1", 0], ["2", 0], ["3", 0], ["4", 0], ["5", 1]]);
    });

    it("has no average, no NPS and every score at zero when nobody answered", () => {
      const figures = questionFigures({ type: "rating", config: { min: 0, max: 10 } }, []);
      expect(figures).toMatchObject({ kind: "rating", answers: 0, average: null, nps: null });
      expect(figures.kind === "rating" && figures.rows.every((r) => r.count === 0 && r.share === 0)).toBe(true);
      expect(figures.kind === "rating" && figures.rows).toHaveLength(11);
    });
  });

  describe("an NPS question (a 0 to 10 rating)", () => {
    it("gives the share of 9s and 10s less the share of 0s to 6s, as a whole number", () => {
      // Three promoters and one detractor of five: (3 - 1) / 5 = +40.
      expect(questionFigures({ type: "rating", config: { min: 0, max: 10 } }, [10, 10, 9, 8, 2])).toMatchObject({ nps: 40, average: 7.8 });
      // One promoter and two detractors of three: -33.3, shown as -33.
      expect(questionFigures({ type: "rating", config: { min: 0, max: 10 } }, [0, 5, 9])).toMatchObject({ nps: -33 });
    });

    it("lists the eleven scores from 0", () => {
      const figures = questionFigures({ type: "rating", config: { min: 0, max: 10 } }, [7, 8]);
      expect(figures.kind === "rating" && figures.rows.map((r) => r.label)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    });
  });

  describe("a choice question", () => {
    it("counts each option, the configured ones first in their order, then any answer outside them", () => {
      expect(questionFigures({ type: "single_choice", config: { choices: ["Red", "Green", "Blue"] } }, ["Red", "Green", "Red", "Purple"])).toEqual({
        kind: "options",
        answers: 4,
        rows: [
          { label: "Red", count: 2, share: 0.5 },
          { label: "Green", count: 1, share: 0.25 },
          { label: "Blue", count: 0, share: 0 },
          { label: "Purple", count: 1, share: 0.25 },
        ],
      });
    });

    it("counts every option a multiple choice answer picked, as a share of the answers", () => {
      expect(questionFigures({ type: "multi_choice", config: { choices: ["Red", "Green", "Blue"] } }, [["Red", "Blue"], ["Red"]])).toEqual({
        kind: "options",
        answers: 2,
        rows: [
          { label: "Red", count: 2, share: 1 },
          { label: "Green", count: 0, share: 0 },
          { label: "Blue", count: 1, share: 0.5 },
        ],
      });
    });

    it("still lists the options, at zero, when nobody answered", () => {
      expect(questionFigures({ type: "single_choice", config: { choices: ["Red", "Green"] } }, [])).toEqual({
        kind: "options",
        answers: 0,
        rows: [
          { label: "Red", count: 0, share: 0 },
          { label: "Green", count: 0, share: 0 },
        ],
      });
    });
  });

  it("counts yes and no", () => {
    expect(questionFigures({ type: "yes_no", config: null }, [true, false, true])).toEqual({
      kind: "options",
      answers: 3,
      rows: [
        { label: "Yes", count: 2, share: 2 / 3 },
        { label: "No", count: 1, share: 1 / 3 },
      ],
    });
  });

  it.each(["short_text", "long_text", "date", "file"])("gives a %s question its number of answers", (type) => {
    expect(questionFigures({ type, config: null }, ["a", "b", "c"])).toEqual({ kind: "count", answers: 3 });
    expect(questionFigures({ type, config: null }, [])).toEqual({ kind: "count", answers: 0 });
  });
});
