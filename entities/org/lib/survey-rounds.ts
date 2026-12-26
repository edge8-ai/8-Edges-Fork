// Survey rounds: a survey that runs again and again (Team Pulse, twice a year)
// keeps each run's responses apart, so one round's results never blend with
// the last one's (T1.104).
//
// The rounds live in `surveys.metadata.rounds`, oldest first, and the last one
// is open. The submit API stamps each new response's `metadata.round` with the
// open round's slug, and the results page shows one round at a time. The round
// sits in the response's metadata rather than in `cohort_slug`, because
// `cohort_slug` names the event a response came from: assignments close by it
// and a trigger reads it.
//
// A round is named by the business date it started ("Since 30 Nov 2026"), so
// nobody has to type a name and no name can go stale.
import { z } from "zod";
import { BUSINESS_TIME_ZONE, businessDate } from "@/kernel/config/dates";

/** A round; `startedBy` is the people.id of whoever started it, absent on rounds started before it was recorded. */
export type SurveyRound = { slug: string; startedAt: string; startedBy?: string };

/** The tab for every response to the survey, across all rounds. */
export const ALL_ROUNDS = "all";

/** A round's slug: `round-` and the business date it started. */
export const ROUND_SLUG = /^round-\d{4}-\d{2}-\d{2}$/;

const roundSchema = z.object({
  slug: z.string().regex(ROUND_SLUG),
  started_at: z.string().datetime({ offset: true }),
  started_by: z.unknown().optional(),
});

const personIdSchema = z.string().uuid();

function metadataObject(metadata: unknown): Record<string, unknown> {
  return metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};
}

/**
 * A survey's rounds, oldest first. A survey with no `rounds` key has none. A
 * malformed entry is left out rather than failing the read, because the submit
 * API reads this on every response and a respondent must never be refused over
 * a bad tag; the start action only ever writes the shape parsed here.
 */
export function surveyRounds(metadata: unknown): SurveyRound[] {
  const raw = metadataObject(metadata).rounds;
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((entry) => {
      const parsed = roundSchema.safeParse(entry);
      if (!parsed.success) return [];
      // A starter that is not a person id is dropped and the round kept, since
      // the round decides where responses are counted and the starter only who
      // is reminded.
      const { slug, started_at, started_by } = parsed.data;
      const by = personIdSchema.safeParse(started_by);
      return [{ slug, startedAt: started_at, ...(by.success ? { startedBy: by.data } : {}) }];
    })
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

/** The open round: the one new responses join. */
export function currentRound(rounds: readonly SurveyRound[]): SurveyRound | null {
  return rounds.at(-1) ?? null;
}

/** What the submit API adds to a new response: the open round's slug, or nothing when the survey has no rounds. */
export function responseRoundStamp(surveyMetadata: unknown): { metadata: { round: string } } | Record<string, never> {
  const round = currentRound(surveyRounds(surveyMetadata));
  return round ? { metadata: { round: round.slug } } : {};
}

/** The round a response was filed under, read back from the stamp above in its metadata, or null when it has none. */
export function responseRound(responseMetadata: unknown): string | null {
  const round = metadataObject(responseMetadata).round;
  return typeof round === "string" && round ? round : null;
}

/**
 * Open a new round at `at`, started by `by` (a people.id, or null for an admin
 * with no person record). Two rounds started on one business day would share a
 * slug, so the second is refused. The starter is who hears that the next round
 * is due when the survey runs on a schedule (T1.104.5).
 */
export function startRound(
  rounds: readonly SurveyRound[],
  at: Date,
  by: string | null = null,
): { ok: true; rounds: SurveyRound[] } | { ok: false; error: string } {
  const slug = `round-${businessDate(at)}`;
  if (rounds.some((r) => r.slug === slug)) return { ok: false, error: "A round already started today." };
  return { ok: true, rounds: [...rounds, { slug, startedAt: at.toISOString(), ...(by ? { startedBy: by } : {}) }] };
}

/** The survey's metadata with its rounds replaced; every other key stays as it was. */
export function metadataWithRounds(metadata: unknown, rounds: readonly SurveyRound[]): Record<string, unknown> {
  return {
    ...metadataObject(metadata),
    rounds: rounds.map((r) => ({ slug: r.slug, started_at: r.startedAt, ...(r.startedBy ? { started_by: r.startedBy } : {}) })),
  };
}

/** The tab a results page shows: the one asked for when it exists, else the open round, else every response. */
export function selectedRound(rounds: readonly SurveyRound[], asked: string | null | undefined): string {
  if (asked === ALL_ROUNDS) return ALL_ROUNDS;
  if (asked && rounds.some((r) => r.slug === asked)) return asked;
  return currentRound(rounds)?.slug ?? ALL_ROUNDS;
}

// "Mon", "30", "Nov", "2026" in the business time zone, so a round started at
// 23:00 in Saigon is labelled with the Saigon date on every server.
function dateParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: BUSINESS_TIME_ZONE,
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return { weekday: part("weekday"), day: part("day"), month: part("month"), year: part("year") };
}

const dayLabel = (iso: string) => {
  const d = dateParts(iso);
  return `${d.day} ${d.month} ${d.year}`;
};
const weekdayLabel = (iso: string) => `${dateParts(iso).weekday} ${dayLabel(iso)}`;

export type RoundTab = { key: string; label: string; note: string };

/**
 * The results page's tabs, newest round first, then every response. A past
 * round runs until the next one started, so its label ends on that day.
 */
export function roundTabs(rounds: readonly SurveyRound[]): RoundTab[] {
  const tabs = rounds.map((round, i): RoundTab => {
    const next = rounds[i + 1];
    if (!next) {
      return {
        key: round.slug,
        label: `Since ${dayLabel(round.startedAt)}`,
        note: `This round opened ${weekdayLabel(round.startedAt)}. New responses join it until you start the next one.`,
      };
    }
    const from = dateParts(round.startedAt);
    const to = dateParts(next.startedAt);
    const fromLabel = from.year === to.year ? `${from.day} ${from.month}` : dayLabel(round.startedAt);
    return {
      key: round.slug,
      label: `${fromLabel} – ${dayLabel(next.startedAt)}`,
      note: `This round ran from ${weekdayLabel(round.startedAt)} to ${weekdayLabel(next.startedAt)}.`,
    };
  });
  const all: RoundTab = {
    key: ALL_ROUNDS,
    label: "All responses",
    note:
      rounds.length > 0
        ? "Every response to this survey, across all rounds."
        : "This survey's responses are not split into rounds yet. Start a round to count new responses on their own.",
  };
  return [...tabs.reverse(), all];
}
