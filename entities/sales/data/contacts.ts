import { isPlaceholderEmail, placeholderEmail } from "@/kernel/config/placeholder-email";
import { legalName } from "@/kernel/config/people-name";
import { getOrCreatePerson } from "@/kernel/data/company-os";
import { ilikeLiteral, matchEveryTerm, stripPostgrestMetacharacters } from "@/kernel/data/postgrest-filter";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { companyOs } from "@/kernel/data/supabase";
import { deleteCompanies, insertCompanies } from "@/kernel/identity/writes";
import { canBeReached, contactKind, looksLikeCompany, mobileOf } from "../lib/rules/party";
import { isDuplicate, mustWrite, salesDb } from "./db";
import { OPPORTUNITY_NOT_FOUND, readOpportunity } from "./opportunities";
import { CONTACT_COLUMNS, contactsOf, type SubjectContact } from "./subjects";

// Who an opportunity is with. Someone typed with an email becomes a person, a
// company's name a company, and anyone else keeps their name and mobile on the
// subject, since a person on file needs an email. When a mobile is all there is
// of anybody, the first of them goes on file with a placeholder address no
// email is ever sent to, so the deal has someone to be with. Whoever is on file
// already is linked, never made twice.

export type ContactInput = {
  name: string;
  /** A mobile or an email. */
  contact: string;
  role: string;
  /** Someone picked from the people on file. */
  personId?: string;
  /** A mobile typed beside the email. */
  mobile?: string;
  /** With only a mobile, and the one the deal is with. */
  asPerson?: true;
};

type PersonRow = { id: string; full_name: string | null; display_name: string | null; preferred_name: string | null; email: string; phone: string | null };
const PERSON_COLUMNS = "id, full_name, display_name, preferred_name, email, phone";
const shownEmail = (email: string): string | null => (isPlaceholderEmail(email) ? null : email);
const nameOf = (r: PersonRow): string => legalName(r, shownEmail(r.email) ?? "No name on record");

export type ContactPick = { personId: string; name: string; email: string | null; phone: string | null };

/** People on file whose name, email or phone hold every word typed: two characters at least, eight people at most. */
export async function contactsMatching(typed: string): Promise<ContactPick[]> {
  const terms = typed.trim().split(/\s+/).map(stripPostgrestMetacharacters).filter((t) => t !== "");
  if (terms.join("").length < 2) return [];
  const query = matchEveryTerm(companyOs.from("people").select(PERSON_COLUMNS).is("archived_at", null), ["full_name", "email", "phone"], terms);
  const rows = mustRows(await query.order("full_name").limit(8), "[sales] people matching") as PersonRow[];
  return rows.map((r) => ({ personId: r.id, name: nameOf(r), email: shownEmail(r.email), phone: r.phone || null }));
}

/** The name on record of each of these still on file. One missing was removed or archived meanwhile. */
export async function pickedPeople(ids: readonly string[]): Promise<Map<string, string>> {
  const rows = await mustPagesIn<PersonRow>(ids, "[sales] people picked", (slice, from, to) =>
    companyOs.from("people").select(PERSON_COLUMNS).in("id", slice).is("archived_at", null).order("id").range(from, to),
  );
  return new Map(rows.map((r) => [r.id, nameOf(r)]));
}

const sameName = (a: string | null, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** The company of this name on file, the oldest when several share it. */
async function companyOnFile(name: string): Promise<string | null> {
  const rows = mustRows(
    await ilikeLiteral(companyOs.from("companies").select("id, name").is("archived_at", null), "name", name).order("created_at").limit(10),
    "[sales] companies by name",
  ) as { id: string; name: string }[];
  return rows.find((c) => sameName(c.name, name))?.id ?? null;
}

/**
 * Someone known by a mobile only. Anyone on file with the same name and mobile is linked rather than
 * made again, one with a real email first, so nobody is asked for it twice. They are found by the
 * mobile on their own record, or on another subject they are a contact of.
 */
async function personByMobile(name: string, mobile: string): Promise<string> {
  const [byPhone, onSubjects] = await Promise.all([
    companyOs.from("people").select("id, full_name, email").eq("phone", mobile).is("archived_at", null).order("created_at").limit(20),
    salesDb.from("sales_subject_contacts").select("person_id, name").eq("contact", mobile).limit(50),
  ]);
  type Found = { id: string; full_name: string | null; email: string | null };
  const linked = (mustRows(onSubjects, "[sales] contacts by mobile") as unknown as { person_id: string | null; name: string }[]).flatMap((c) => (c.person_id && sameName(c.name, name) ? [c.person_id] : []));
  const throughSubjects = await mustPagesIn<Found>([...new Set(linked)], "[sales] the people those contacts are", (slice, from, to) =>
    companyOs.from("people").select("id, full_name, email").in("id", slice).is("archived_at", null).order("id").range(from, to),
  );
  const candidates = [...(mustRows(byPhone, "[sales] people by mobile") as Found[]).filter((r) => sameName(r.full_name, name)), ...throughSubjects];
  const found = candidates.find((r) => !isPlaceholderEmail(r.email)) ?? candidates[0];
  if (found) return found.id;
  const person = await getOrCreatePerson({ email: placeholderEmail(), name, phone: mobile, source: "sales" });
  if (!person.ok) throw new Error(`[sales] a person with only a mobile: ${person.error}`);
  return person.id;
}

/** `made` collects the companies this makes, so a save that is refused can take them back. */
async function partyFor(input: ContactInput, made: string[]): Promise<{ person_id: string | null; company_id: string | null }> {
  if (input.personId) return { person_id: input.personId, company_id: null };
  const name = input.name.trim();
  if (looksLikeCompany(name)) {
    const known = await companyOnFile(name);
    if (known) return { person_id: null, company_id: known };
    const res = await insertCompanies({ name }).select("id").single();
    if (res.error || !res.data) throw new Error(`[sales] a contact's company: ${res.error?.message ?? "no row"}`);
    made.push(res.data.id);
    return { person_id: null, company_id: res.data.id };
  }
  if (contactKind(input.contact) === "email") {
    const person = await getOrCreatePerson({ email: input.contact.trim(), name, phone: mobileOf(input), source: "sales" });
    if (!person.ok) throw new Error(`[sales] a contact's person: ${person.error}`);
    return { person_id: person.id, company_id: null };
  }
  if (input.asPerson && contactKind(input.contact) === "phone") return { person_id: await personByMobile(name, input.contact.trim()), company_id: null };
  return { person_id: null, company_id: null };
}

/** Companies made for a save that was then refused; a failure to take them back is logged, never said. */
async function takeBackCompanies(ids: string[]): Promise<void> {
  for (const id of ids) {
    const { error } = await deleteCompanies().eq("id", id);
    if (error) console.error(`[sales] contacts were refused, and the company ${id} made for one was not taken back`, error.message);
  }
}

/** Adds these to a subject, in order from `firstPosition`. Null, with nothing added, when one of them is on it already. */
export async function addContacts(subjectId: string, contacts: readonly ContactInput[], firstPosition: number): Promise<SubjectContact[] | null> {
  const made: string[] = [];
  const rows: Record<string, unknown>[] = [];
  try {
    for (const [i, input] of contacts.entries()) {
      const party = await partyFor(input, made);
      rows.push({ subject_id: subjectId, ...party, name: input.name.trim(), contact: mobileOf(input), role: input.role.trim(), position: firstPosition + i });
    }
  } catch (err) {
    await takeBackCompanies(made);
    throw err;
  }
  const res = await salesDb.from("sales_subject_contacts").insert(rows).select(CONTACT_COLUMNS);
  if (res.error) await takeBackCompanies(made);
  if (isDuplicate(res.error)) return null;
  mustWrite(res, "a subject's contacts");
  return (res.data ?? []) as unknown as SubjectContact[];
}

/** A known subject whose contacts are none of them on file gives its first one with a mobile a person, so a new opportunity has someone to be with. */
export async function withPersonOnFile(contacts: readonly SubjectContact[]): Promise<SubjectContact[]> {
  if (contacts.some((c) => c.person_id || c.company_id)) return [...contacts];
  const first = contacts.find((c) => contactKind(c.contact) === "phone");
  if (!first?.contact) return [...contacts];
  const personId = await personByMobile(first.name, first.contact.trim());
  mustWrite(await salesDb.from("sales_subject_contacts").update({ person_id: personId }).eq("id", first.id).is("person_id", null), "a contact's person");
  return contacts.map((c) => (c.id === first.id ? { ...c, person_id: personId } : c));
}

/** One more contact on an opportunity's subject, after the others. */
export async function addContactTo(dealId: string, input: ContactInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const opportunity = await readOpportunity(dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  if (!canBeReached(input)) return { ok: false, error: "Add their name, and a mobile or an email." };
  if (input.personId && !(await pickedPeople([input.personId])).has(input.personId)) return { ok: false, error: "They are no longer on file. Pick again." };
  const there = (await contactsOf([opportunity.subjectId])).get(opportunity.subjectId) ?? [];
  const added = await addContacts(opportunity.subjectId, [input], Math.max(-1, ...there.map((c) => c.position)) + 1);
  return added ? { ok: true } : { ok: false, error: `${input.name.trim()} is already on it.` };
}
