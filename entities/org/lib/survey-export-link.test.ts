import { describe, expect, it } from "vitest";
import { surveyExportHref } from "./survey-export-link";

// The Export panel's button is a link to the download route, so the link is
// the panel's whole contract with the route: these are the URLs the route's
// own tests parse.
const SURVEY = "11111111-1111-4111-8111-111111111111";
const DANA = "22222222-2222-4222-8222-222222222222";
const MINH = "33333333-3333-4333-8333-333333333333";
const base = { survey: SURVEY, round: "all", team: "all" as const, members: null, summary: false, anonymous: false };

describe("surveyExportHref", () => {
  it("names the survey, round and team, and no member for Everyone", () => {
    expect(surveyExportHref(base)).toBe(`/admin/operations/surveys/export?survey=${SURVEY}&round=all&team=all`);
  });

  it("repeats member once per ticked person, and adds the summary when asked", () => {
    const href = surveyExportHref({ ...base, round: "round-2026-11-30", team: "contract", members: [DANA, MINH], summary: true });
    expect(href).toBe(`/admin/operations/surveys/export?survey=${SURVEY}&round=round-2026-11-30&team=contract&member=${DANA}&member=${MINH}&summary=1`);
  });

  it("sends no team or member for an anonymous survey", () => {
    expect(surveyExportHref({ ...base, team: "contract", members: [DANA], anonymous: true })).toBe(`/admin/operations/surveys/export?survey=${SURVEY}&round=all`);
  });
});
