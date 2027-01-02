// The named lists and searches of company_os.people (I2.335): who matches,
// where people.ts answers what is known about people whose ids the caller
// already has. The rules are the same: one fixed column list each, a failed
// read is raised, and a wider question is a new read rather than a wider one.
//
// Archived people are left out here, because a list offers people to choose or
// to write to; the two reads that can count them say so. A list is read to its
// end a page at a time, since the database answers at most a thousand rows and
// a list cut there looks complete. A blank search finds nobody.
//
// A read that answers with an address says WithEmail in its name, as in
// people.ts, and is only for a reader who may see it: a picker that hands its
// rows to the browser would send every address with them. None here answers with
// names alone, because no caller asks for that yet; add one when one does.
import { NAME_FIELDS } from "@/kernel/config/people-name";
import { companyOs } from "@/kernel/data/supabase";
import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { ilikeLiteral, matchEveryTerm, stripPostgrestMetacharacters } from "@/kernel/data/postgrest-filter";
import type { ArchivedPeople, PersonRow } from "@/kernel/data/people";

type Column = Exclude<keyof PersonRow & string, "id">;
type Found<C extends Column> = { id: string } & Pick<PersonRow, C>;

const select = (columns: readonly Column[], archived: ArchivedPeople = "exclude") => {
  const query = companyOs.from("people").select<string, Record<string, unknown>>(["id", ...columns].join(", "));
  return archived === "include" ? query : query.is("archived_at", null);
};
type Query = ReturnType<typeof select>;

const everyPage = <C extends Column>(what: string, columns: readonly C[], narrow: (query: Query) => Query = (q) => q, archived?: ArchivedPeople) =>
  mustPages<Found<C>>(`[people] ${what}`, (from, to) => narrow(select(columns, archived)).order("id").range(from, to));

/** Everyone on file, with their address: for a picker that may offer anybody. Send the browser the shown name, not the row. */
export const listPeopleNamesWithEmail = () => everyPage("everyone's names", NAME_FIELDS);

/** Everyone whose is_team_member flag is set. Who is on the team NOW is listCurrentTeamPeople (kernel/identity/team-people.ts). */
export const listPeopleFlaggedTeamWithEmail = ({ archived = "exclude" }: { archived?: ArchivedPeople } = {}) =>
  everyPage("flagged as team", NAME_FIELDS, (q) => q.eq("is_team_member", true), archived);

/** Who agreed to marketing email, for counting an audience: no name and no address. */
export const listSubscribedPeople = () => everyPage("subscribed", ["is_team_member"], (q) => q.eq("marketing_consent", "subscribed"));

/**
 * People with everything that decides whether a marketing message may reach
 * them. `consent` has no default: "subscribed" keeps to people who agreed, and
 * "any" is everybody, people who refused included. Nothing else is filtered:
 * do_not_contact, is_team_member and persona are columns for the caller to
 * check before anything is sent. `personas` empty or left out means any persona; `ids` left out means
 * everybody, and `ids` empty means nobody, so an audience that resolved to no
 * one never becomes the whole list.
 */
export function listMarketingContactsWithEmail({ consent, personas = [], ids }: { consent: "subscribed" | "any"; personas?: readonly string[]; ids?: readonly string[] }) {
  const columns = [...NAME_FIELDS, "persona", "do_not_contact", "is_team_member", "marketing_consent"] as const;
  const what = "marketing contacts";
  const narrow = (query: Query) => {
    const consenting = consent === "subscribed" ? query.eq("marketing_consent", "subscribed") : query;
    return personas.length > 0 ? consenting.in("persona", [...personas]) : consenting;
  };
  if (ids === undefined) return everyPage(what, columns, narrow);
  return mustPagesIn<Found<(typeof columns)[number]>>([...new Set(ids)], `[people] ${what}`, (slice, from, to) =>
    narrow(select(columns).in("id", slice)).order("id").range(from, to),
  );
}

/** The same standing without a name or an address, for counting. */
export const listAudienceFlags = () => everyPage("audience flags", ["persona", "do_not_contact", "is_team_member", "marketing_consent"]);

/** Where each contact came from, for counting. */
export const listContactOrigins = () => everyPage("contact origins", ["persona", "source", "country"]);

/** The contacts added last. Somebody with no persona yet is kept, whatever is left out: most new contacts have none. */
export async function newestContactsWithEmail({ limit, withoutPersonas = [] }: { limit: number; withoutPersonas?: readonly string[] }) {
  const columns = [...NAME_FIELDS, "persona", "source", "created_at"] as const;
  const all = select(columns);
  const query = withoutPersonas.length > 0 ? all.or(`persona.is.null,persona.not.in.(${withoutPersonas.join(",")})`) : all;
  return mustRows(await query.order("created_at", { ascending: false }).limit(limit), "[people] newest contacts") as unknown as Found<(typeof columns)[number]>[];
}

async function matching<C extends Column>(terms: readonly string[], limit: number, within: readonly Column[], columns: readonly C[]): Promise<Found<C>[]> {
  // matchEveryTerm drops a double quote as well, so a term of quotes alone is
  // blank too: left in, it would match everybody who has a name.
  const usable = terms.map((term) => stripPostgrestMetacharacters(term).replace(/"/g, "").trim()).filter(Boolean);
  if (usable.length === 0) return [];
  return mustRows(await matchEveryTerm(select(columns), within, usable).order("full_name").limit(limit), "[people] matching") as unknown as Found<C>[];
}

/** People whose name or address holds every term. Pass a phrase as one term to keep its words together. */
export const peopleMatchingWithEmail = (terms: readonly string[], limit: number) => matching(terms, limit, ["full_name", "email"], NAME_FIELDS);

/** The same, searching phone numbers too and answering with them. */
export const peopleMatchingWithEmailAndPhone = (terms: readonly string[], limit: number) =>
  matching(terms, limit, ["full_name", "email", "phone"], [...NAME_FIELDS, "phone"]);

/** Whoever this phone number is recorded for, oldest first, twenty at most. The number is matched as stored. */
export async function peopleByPhoneWithEmail(phone: string): Promise<Found<(typeof NAME_FIELDS)[number]>[]> {
  if (!phone.trim()) return [];
  return mustRows(await select(NAME_FIELDS).eq("phone", phone).order("created_at").limit(20), "[people] by phone") as unknown as Found<(typeof NAME_FIELDS)[number]>[];
}

/** People recorded under exactly this full name, case aside: possible duplicates of `leaveOut`. */
export async function peopleByFullNameWithEmail(name: string, { leaveOut, limit }: { leaveOut?: string; limit: number }): Promise<Found<"email">[]> {
  const wanted = name.trim();
  if (!wanted) return [];
  const all = select(["email"]);
  const others = leaveOut ? all.neq("id", leaveOut) : all;
  return mustRows(await ilikeLiteral(others, "full_name", wanted).limit(limit), "[people] by full name") as unknown as Found<"email">[];
}

/** Everyone whose address ends this way ("@example.com"), archived people included, with their metadata: for matching an outside system's list to ours. */
export async function peopleAtDomainWithEmailAndMetadata(ending: string): Promise<Found<"email" | "metadata">[]> {
  if (!ending.trim()) return [];
  return everyPage("by email ending", ["email", "metadata"], (q) => ilikeLiteral(q, "email", ending.trim(), (escaped) => `%${escaped}`), "include");
}
