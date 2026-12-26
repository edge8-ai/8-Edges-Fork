// The survey export's link (O1.157.6): what the Export panel's button points
// at, and the filter values the download route accepts. It holds no server
// import, so the panel in the browser and the route on the server read the
// same values and cannot drift apart.

/** The team filter's values. `all` holds every employment type, part-time and intern too. */
export const EXPORT_TEAMS = ["all", "full_time", "contract"] as const;
export type ExportTeam = (typeof EXPORT_TEAMS)[number];

/**
 * The most members one export names. Each ticked member is a `member`
 * parameter in the download link, so the cap bounds the link's length: a
 * hundred `&member=<uuid>` pairs come to about 4.4 KB of query string, inside
 * common URL limits.
 * A list longer than that is Everyone in all but name.
 */
export const MAX_EXPORT_MEMBERS = 100;

const SURVEY_EXPORT_PATH = "/admin/operations/surveys/export";

/** The panel's choices as a download link. `members` null is Everyone, and an anonymous survey sends no team or member. */
export function surveyExportHref(choice: {
  survey: string;
  round: string;
  team: ExportTeam;
  members: readonly string[] | null;
  summary: boolean;
  anonymous: boolean;
}): string {
  const params = new URLSearchParams({ survey: choice.survey, round: choice.round });
  if (!choice.anonymous) {
    params.set("team", choice.team);
    // The route reads `member` once per ticked person.
    for (const id of choice.members ?? []) params.append("member", id);
  }
  if (choice.summary) params.set("summary", "1");
  return `${SURVEY_EXPORT_PATH}?${params.toString()}`;
}
