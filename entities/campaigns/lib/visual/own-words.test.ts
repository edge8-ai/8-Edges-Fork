import { describe, expect, it } from "vitest";
import { fragmentError, pointsElsewhere, wordsNotInPost } from "./own-words";

const POST = "Two-thirds of the 58 companies reported hiring less. Ten hired more. It grew 1.5 times. They built copies of every record. Don't buy a tool.";

describe("wordsNotInPost", () => {
  it("accepts the post's words in another form or order", () => {
    expect(wordsNotInPost("Companies report they hire less", POST)).toEqual([]);
    expect(wordsNotInPost("Do not build a copy of the record", POST)).toEqual([]);
  });

  it("allows two words of its own, and names every one past that once", () => {
    expect(wordsNotInPost("Each copy means another record", POST)).toEqual([]);
    expect(wordsNotInPost("Layoffs hit companies hard, and layoffs grew", POST)).toEqual(["layoffs", "hit", "hard"]);
  });

  it("takes a number only as the post states it, in words or digits", () => {
    expect(wordsNotInPost("58 companies, 10 hired more, 1.5 times", POST)).toEqual([]);
    expect(wordsNotInPost("5 companies grew 15 times", POST)).toEqual(["5", "15"]);
  });

  it("does not let a quantity in that the post never claims", () => {
    expect(wordsNotInPost("Most companies always hired less", POST)).toEqual(["most", "always"]);
  });
});

describe("pointsElsewhere", () => {
  it("catches a line that opens on a word for something not shown", () => {
    expect(["It is on more resumes every month.", "Those circles are your month-end chase."].map(pointsElsewhere)).toEqual([true, true]);
    expect(["Italy hired more.", "Put it in one database."].map(pointsElsewhere)).toEqual([false, false]);
  });
});

describe("fragmentError", () => {
  it("catches a line cut at the start or the end", () => {
    expect(fragmentError("who opens Monday by chasing reports.")).toMatch(/small letter/);
    expect(fragmentError("A report is a hand-built copy of")).toMatch(/ends on "of"/);
  });

  it("passes a whole line, a quotation and a number", () => {
    for (const line of ["The tool was never the problem.", '"Proficient in ChatGPT" says one thing.', "58 companies, one pattern"]) expect(fragmentError(line)).toBeNull();
  });
});
