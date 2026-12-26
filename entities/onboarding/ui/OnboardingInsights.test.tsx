import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HiresOverview, turnoutSentence } from "./OnboardingInsights";

// The page's headline carries the turnout sentence, so the card under it shows
// only the two sides, and is left out when there were no hires to split.
const draw = (outcomes: Parameters<typeof HiresOverview>[0]["outcomes"]) => renderToStaticMarkup(<HiresOverview outcomes={outcomes} year="2026" />);

describe("Onboarding · how the year's hires turned out", () => {
  it("says it once, in the headline, with the split in the card", () => {
    const outcomes = { hires: 13, lost: 5, stayed: 8, onProbation: 0, leftThisYear: 23 };
    expect(turnoutSentence(outcomes)).toBe("5 of 13 hires left before probation ended.");
    const html = draw(outcomes);
    expect(html).toContain("<b>5 left</b> during probation (38%)");
    expect(html).toContain("<b>8 stayed</b> past probation (62%)");
    expect(html).not.toContain("hires left before probation ended");
  });

  it("keeps a headline and drops the split when nobody was hired", () => {
    const outcomes = { hires: 0, lost: 0, stayed: 0, onProbation: 0, leftThisYear: 2 };
    expect(turnoutSentence(outcomes)).toBe("No employees were hired.");
    const html = draw(outcomes);
    expect(html).not.toContain("ats-turnout");
    expect(html).toContain("People who left in 2026");
  });
});
