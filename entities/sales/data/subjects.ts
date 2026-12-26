import { ilikeLiteral } from "@/kernel/data/postgrest-filter";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { mustWrite, salesDb } from "./db";

// What opportunities are about (a kitchen, a vehicle, a site), and who to speak
// to about it. A subject is one row however many opportunities it has had, so
// the next one finds who it was with. It is told apart by its name and detail
// on one line, in any case.

export type SubjectRow = { id: string; name: string; detail: string };
export type SubjectContact = {
  id: string;
  subject_id: string;
  person_id: string | null;
  company_id: string | null;
  name: string;
  contact: string | null;
  role: string;
  position: number;
};
export type SubjectWithContacts = SubjectRow & { contacts: SubjectContact[] };

const SUBJECT_COLUMNS = "id, name, detail";
export const CONTACT_COLUMNS = "id, subject_id, person_id, company_id, name, contact, role, position";

export const oneLine = (part: string): string => part.replace(/\s+/g, " ").trim();

/** The key the table is unique by (its generated subject_key says the same). */
export const subjectKey = (name: string, detail: string): string => `${oneLine(name)} ${oneLine(detail)}`.trim().toLowerCase();

/** A subject in one line: "14 Example Street, Exampleville". */
export const subjectLine = (s: Pick<SubjectRow, "name" | "detail">): string => (s.detail ? `${s.name}, ${s.detail}` : s.name);

export async function contactsOf(subjectIds: readonly string[]): Promise<Map<string, SubjectContact[]>> {
  const rows = await mustPagesIn<SubjectContact>([...new Set(subjectIds)], "[sales] subject contacts", (slice, from, to) =>
    salesDb.from("sales_subject_contacts").select(CONTACT_COLUMNS).in("subject_id", slice).order("position").order("id").range(from, to),
  );
  const bySubject = new Map<string, SubjectContact[]>();
  for (const row of rows) bySubject.set(row.subject_id, [...(bySubject.get(row.subject_id) ?? []), row]);
  return bySubject;
}

export async function subjectsById(ids: readonly string[]): Promise<Map<string, SubjectRow>> {
  const rows = await mustPagesIn<SubjectRow>([...new Set(ids)], "[sales] subjects", (slice, from, to) =>
    salesDb.from("sales_subjects").select(SUBJECT_COLUMNS).in("id", slice).order("id").range(from, to),
  );
  return new Map(rows.map((r) => [r.id, r]));
}

async function withContacts(rows: readonly SubjectRow[]): Promise<SubjectWithContacts[]> {
  const contacts = await contactsOf(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, contacts: contacts.get(r.id) ?? [] }));
}

/** Five at most that start with what is typed, three characters at least; "name, detail" finds what the two fields typed apart do. */
export async function subjectsMatching(profileId: string, typed: string): Promise<SubjectWithContacts[]> {
  const key = oneLine(typed).toLowerCase();
  if (key.length < 3) return [];
  const keys = [...new Set([key, key.replace(/\s*,\s*(?=[^,]*$)/, " ").trim()])];
  const found = await Promise.all(
    keys.map(async (k) =>
      mustRows(
        await ilikeLiteral(salesDb.from("sales_subjects").select(SUBJECT_COLUMNS).eq("profile_id", profileId), "subject_key", k, (escaped) => `${escaped}%`)
          .order("name")
          .limit(5),
        "[sales] subjects matching",
      ) as unknown as SubjectRow[],
    ),
  );
  return withContacts([...new Map(found.flat().map((r) => [r.id, r])).values()].slice(0, 5));
}

/** The subject by this name and detail, or null. */
export async function subjectAt(profileId: string, name: string, detail: string): Promise<SubjectWithContacts | null> {
  const rows = mustRows(
    await salesDb.from("sales_subjects").select(SUBJECT_COLUMNS).eq("profile_id", profileId).eq("subject_key", subjectKey(name, detail)).limit(1),
    "[sales] a subject by its name",
  ) as unknown as SubjectRow[];
  return (await withContacts(rows))[0] ?? null;
}

/** The subject by this name and detail, made if there is none; two people adding the same one at once get the one row. */
export async function subjectIdFor(profileId: string, name: string, detail: string): Promise<string> {
  const res = await salesDb
    .from("sales_subjects")
    .upsert({ profile_id: profileId, name: oneLine(name), detail: oneLine(detail) }, { onConflict: "profile_id,subject_key", ignoreDuplicates: true })
    .select("id");
  mustWrite(res, "a subject");
  const made = (res.data as { id: string }[] | null)?.[0]?.id;
  const id = made ?? (await subjectAt(profileId, name, detail))?.id;
  if (!id) throw new Error(`[sales] the subject "${subjectKey(name, detail)}" was not saved`);
  return id;
}
