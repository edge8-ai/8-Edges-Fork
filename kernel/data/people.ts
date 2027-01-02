// The named reads of company_os.people, by id. The table says who somebody is,
// how to reach them and what they may be sent, and it had been read from 148
// places with a column list spelled at each (I2.335). A list spelled at the
// call site is how an address or a do-not-contact flag travels to a screen that
// never needed one, so each read here has a name and one fixed list, and a
// caller picks the narrowest that answers its question. Lists and searches over
// the whole table are in people-lists.ts; a lookup by email address is
// kernel/identity/person-by-email.ts.
//
// Four rules hold for every read here, and people.test.ts proves them:
//
//   - It answers a map by person id. An id nobody has is missing from the map.
//   - A failed read is raised (ReadFailure), never an empty map. A caller whose
//     page can do without the answer names its fallback with orFallback.
//   - A read that brings an address along with something else says so in its
//     name (WithEmail, or a sign-in, or a whole record).
//   - Archived people are included, because a record still has to name whoever
//     it points at. `{ archived: "exclude" }` leaves them out, and says so at
//     the call.
//
// Columns that say something private are kept apart, each in its own read, so
// that asking for a name never brings one along: an address, a phone, where
// somebody lives, an emergency contact, marketing standing, the sign-in link,
// `metadata`. A caller that needs two of them makes two reads. To widen a read
// is to widen it for every caller; add a new one instead.
import { NAME_FIELDS, NAME_ONLY_FIELDS } from "@/kernel/config/people-name";
import { companyOs } from "@/kernel/data/supabase";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import type { Tables } from "@/kernel/data/supabase/database.types";

export type PersonRow = Tables<{ schema: "company_os" }, "people">;
type Column = Exclude<keyof PersonRow & string, "id">;

/**
 * Whether an archived person counts. "exclude" leaves out somebody the company
 * has put away; each caller says which it means.
 */
export type ArchivedPeople = "exclude" | "include";

type Options = { archived?: ArchivedPeople };
type Ids = readonly (string | null | undefined)[];

async function rowsById<R extends { id: string }>(what: string, columns: string, ids: Ids, archived: ArchivedPeople): Promise<Map<string, R>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  const rows = await mustPagesIn<R>(unique, `[people] ${what}`, (slice, from, to) => {
    const query = companyOs.from("people").select<string, Record<string, unknown>>(columns).in("id", slice);
    return (archived === "exclude" ? query.is("archived_at", null) : query).order("id").range(from, to);
  });
  return new Map(rows.map((row) => [row.id, row]));
}

// The row type is taken from the column list itself, so the two cannot drift.
const byId =
  <C extends Column>(what: string, ...columns: C[]) =>
  (ids: Ids, { archived = "include" }: Options = {}): Promise<Map<string, { id: string } & Pick<PersonRow, C>>> =>
    rowsById(what, ["id", ...columns].join(", "), ids, archived);

/** Which of these ids are on file, and whether each has been archived. */
export const peopleOnFile = byId("on file", "archived_at");

/** What to call them, without their address: for a name shown to someone who may not see it. Read with personName(). */
export const peopleNames = byId("names", ...NAME_ONLY_FIELDS);

/** What to call them, with the address personName() falls back to. Only where the reader may see it. */
export const peopleNamesWithEmail = byId("names with email", ...NAME_FIELDS);

/** What to greet them by in a message to them, and where it goes. Read with greetingName(). */
export const peopleGreetingsWithEmail = byId("greetings", ...NAME_FIELDS, "first_name");

/** Their address exactly as stored, placeholders included. peopleEmailsOnRecord (kernel/identity/team-people.ts) reads a placeholder as none. */
export const peopleEmails = byId("emails", "email");

export const peoplePhones = byId("phones", "phone");

export const peoplePlaces = byId("places", "city", "country");

/** What a sender needs to choose a decent hour. */
export const peopleTimezones = byId("timezones", "timezone", "country");

/** The hours of focused work they plan for in a day, and the timezone the day is in. */
export const peopleFocusHours = byId("focus hours", "timezone", "daily_focus_hours");

export const peopleFaces = byId("faces", "avatar_url");

/** How each of them first came on file ("survey", "website"), which is what tells a real relationship from a survey answer. */
export const peopleSources = byId("sources", "source");

/** The is_team_member flag on the person. Who is on the team NOW is a question about memberships: currentTeamPersonIds. */
export const peopleTeamFlags = byId("team flags", "is_team_member");

/** The CRM's tag for where they stand with us (prospect, client, job_seeker). It says nothing about who is on the team. */
export const peoplePersonas = byId("personas", "persona");

/** The sign-in behind the person: for inviting them, or finding their account. */
export const peopleSignIns = byId("sign-ins", "email", "auth_user_id", "archived_at");

/**
 * The free-form record on the person. It is private: a personal email address,
 * a home town and a birth month and day sit in it beside certifications and
 * onboarding answers. Pick out the key you need on the server, never pass it on
 * whole. Before writing it back, a failed read must stop the write, or the write
 * wipes everything else in it.
 */
export const peopleMetadata = byId("metadata", "metadata");

/** The address Lark knows them by, where it is not their email. */
export const peopleLarkEmails = byId("Lark emails", "lark_email");

/** Whether they have turned Lark direct messages off. */
export const peopleLarkOptOuts = byId("Lark opt-outs", "lark_dm_opt_out");

/** Everything that decides whether a marketing message may be sent to them. */
export const peopleMarketingStanding = byId("marketing standing", "persona", "do_not_contact", "is_team_member", "marketing_consent", "archived_at");

/** What the admin page of a team member shows from the person. What it shows from their metadata is a read of its own, peopleMetadata. */
export const peopleTeamPages = byId("team pages", "avatar_url", "graduated_from");

/** Whom to call for them. Only behind the permission to see personal details (people-private-reads.test.ts holds who may import it). */
export const peopleEmergencyContacts = byId("emergency contacts", "emergency_contact_name", "emergency_contact_phone");

/** The whole row, every private column in it: for the CRM's own page of one contact, and nothing else (people-private-reads.test.ts). */
export const peopleWholeRecords = (ids: Ids, { archived = "include" }: Options = {}): Promise<Map<string, PersonRow>> =>
  rowsById<PersonRow>("whole records", "*", ids, archived);

// Both columns are unique in the database, so there is one holder or none.
// Whether an archived holder counts has no default: a sign-in link must never go
// to one, while a login one still holds is not free, and peopleByEmail, the other
// way of finding a person, leaves them out unless told.
async function holderOf(column: "auth_user_id" | "github_login", value: string, archived: ArchivedPeople): Promise<string | null> {
  const query = companyOs.from("people").select("id").eq(column, value);
  const rows = mustRows(await (archived === "exclude" ? query.is("archived_at", null) : query).limit(1), `[people] by ${column}`);
  return rows[0]?.id ?? null;
}

/** Whose sign-in this is. A failed read raises: "nobody" would sign a member out or make them a second person. */
export const personIdOfAuthUser = (authUserId: string, { archived }: Required<Options>): Promise<string | null> =>
  holderOf("auth_user_id", authUserId, archived);

/** Who holds this GitHub login. A failed read raises: "nobody" would let a second person take it. */
export const personIdOfGithubLogin = (login: string, { archived }: Required<Options>): Promise<string | null> =>
  holderOf("github_login", login, archived);
