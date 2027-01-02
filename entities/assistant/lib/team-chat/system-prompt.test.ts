// The team chat's Quests section speaks asks (AK.7): it answers in ask words,
// links the Asks page, and leaves the assistant no way to send an ask itself.
import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "./system-prompt";

const prompt = buildSystemPrompt({ userName: null });
const section = prompt.slice(prompt.indexOf("## Asks"), prompt.indexOf("## Finding people and giving links"));

describe("the Asks section of the team chat prompt", () => {
  it("exists and links the Asks page", () => {
    expect(section.length).toBeGreaterThan(0);
    expect(section).toContain("[Asks](/team/asks)");
  });

  it("says nothing is sent until the person presses Send ask", () => {
    expect(section).toMatch(/Send ask/);
    expect(section).toMatch(/Never say an ask was sent/);
  });

  it("uses no quest, game or old-page words anywhere in the prompt", () => {
    expect(prompt).not.toMatch(/\/team\/quests/);
    expect(prompt).not.toMatch(/Raid|Beacon|Evolve|Summon|Bounty|bounties|\bseats?\b|raise a hand|Turn-in/);
  });
});

// O1.168: a contractor has no leave and cannot open the Time off page, so the
// prompt names that page only under the rule that depends on my_time_off.
describe("the Time off section of the team chat prompt", () => {
  const start = prompt.indexOf("## Time off (depends on whether you have the my_time_off tool)");
  const timeOff = prompt.slice(start, prompt.indexOf("## Asks"));

  it("links the page for someone with the tool, and refuses the link without it", () => {
    expect(start).toBeGreaterThan(-1);
    expect(timeOff).toMatch(/With my_time_off:[\s\S]*\[Time Off\]\(\/team\/time-off\)/);
    expect(timeOff).toMatch(/Without my_time_off:[\s\S]*never link it/);
  });

  it("is the only place that names the page", () => {
    expect(prompt.split("/team/time-off")).toHaveLength(2);
    expect(timeOff).toContain("/team/time-off");
  });
});
