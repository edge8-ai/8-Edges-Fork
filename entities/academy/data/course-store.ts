// Where the courses made through the connector are kept: the table
// company_os.academy_courses (migration 20261223100000_academy_courses.sql),
// one row a course, with what learners see (`published`) and the waiting change
// (`draft`) side by side.
//
// The narration the connector makes for a course's films is kept here too, in
// the private bucket academy-media (the last part of this file).
//
// Every server instance shares the table, so a row is changed the way
// lib/course/rows.ts says: written back only while it is still as it was read. Here
// that is a filter on the write (`version` and `draft_at` as they were seen)
// and a count of the rows the write touched, the app's usual guarded update.
import { existsSync } from "node:fs";
import path from "node:path";
import { mustRows, ReadFailure } from "@/kernel/data/read";
import { companyOsUntyped, supabase, type Json } from "@/kernel/data/supabase";
import { rowsIn, type CourseRow, type CourseTable } from "../lib/course/rows";
import type { CourseData } from "../lib/course/schema";

const WHAT = "[academy/courses] academy_courses";
const COLUMNS = "slug, published, version, published_at, published_by, draft, draft_at, draft_by";

type Kept = Omit<CourseRow, "published" | "draft"> & { published: Json | null; draft: Json | null };

// A course is checked against the schema before it is saved (catalog.ts), so what comes back is read as one.
const fromDb = (r: Kept): CourseRow => ({ ...r, published: r.published as CourseData | null, draft: r.draft as CourseData | null });
const toDb = (r: CourseRow): Kept => ({
  slug: r.slug,
  published: r.published as unknown as Json,
  version: r.version,
  published_at: r.published_at,
  published_by: r.published_by,
  draft: r.draft as unknown as Json,
  draft_at: r.draft_at,
  draft_by: r.draft_by,
});

// The generated types hold this table only once a deployment has it, so the rows are typed here (Kept).
const courses = () => companyOsUntyped.from("academy_courses");
const failed = (doing: string, error: { message: string }) => new Error(`${WHAT}: could not ${doing}: ${error.message}`);

/** The table, as lib/course/rows.ts needs it. Exported for its test. */
export const courseTable: CourseTable = {
  async all() {
    return mustRows(await courses().select(COLUMNS).order("created_at", { ascending: true }).order("slug", { ascending: true }), WHAT).map((r) => fromDb(r as Kept));
  },

  async one(slug) {
    const { data, error } = await courses().select(COLUMNS).eq("slug", slug).maybeSingle();
    if (error) throw new ReadFailure(WHAT, error.message);
    return data ? fromDb(data as Kept) : null;
  },

  async add(row) {
    const { error } = await courses().insert(toDb(row));
    if (!error) return true;
    // 23505: the slug has a row already, added by someone else a moment ago.
    if (error.code === "23505") return false;
    throw failed("add a course", error);
  },

  async put(row, seen) {
    const still = courses().update(toDb(row)).eq("slug", row.slug).eq("version", seen.version);
    const { data, error } = await (seen.draft_at === null ? still.is("draft_at", null) : still.eq("draft_at", seen.draft_at)).select("slug");
    if (error) throw failed("save a course", error);
    return (data ?? []).length === 1;
  },

  async drop(slug, seen) {
    const still = courses().delete().eq("slug", slug).eq("version", seen.version);
    const { data, error } = await (seen.draft_at === null ? still.is("draft_at", null) : still.eq("draft_at", seen.draft_at)).select("slug");
    if (error) throw failed("remove a course", error);
    return (data ?? []).length === 1;
  },
};

export const { readStoredRows, changeStoredRow } = rowsIn(courseTable);

/** Whether a media file is in a course's folder (public/academy/<slug>/). The connector cannot add one there. */
export const hasMedia = (slug: string, name: string): boolean => existsSync(path.join(process.cwd(), "public/academy", slug, name));

// ---- The media the connector keeps itself ----
// The narration voice_films makes (lib/course/narrate.ts) cannot go in public/: that
// folder is part of a deployment, and a course made in a conversation has
// none. It is kept in the bucket academy-media
// (made by the same migration as the table): one folder a course,
// named by its slug, and one more for the lines already read out (lib/course/voice.ts).
//
// Private the way the house's buckets are: no public address and no policies.
// This file reads and writes with the service-role client, and a learner gets
// a file through /api/academy/media, which asks who they are first. A name is
// a plain file name: nothing here is given a path a caller wrote.

const WHERE = "[academy/courses] academy-media";
const media = () => supabase.storage.from("academy-media");
const plain = (part: string) => /^[a-z0-9-][a-z0-9._-]*$/.test(part) && !part.includes("..");
// The bucket takes these two kinds and no other: a film's sound, and the note of when the voice service was last asked.
const kindOf = (name: string) => (name.endsWith(".json") ? "application/json" : "audio/mpeg");
/** storage-js gives a missing object as HTTP 404, or as HTTP 400 with the body's own code "404" (see entities/hiring/api/careers/apply/route.ts). */
const gone = (error: { message: string; status?: number; statusCode?: string }) => error.status === 404 || error.statusCode === "404" || /not found/i.test(error.message);
const LIST_PAGE = 1000;

/** The names of the files kept in a folder. A folder nothing was kept in has none. */
export async function keptNames(folder: string): Promise<Set<string>> {
  const names = new Set<string>();
  if (!plain(folder)) return names;
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await media().list(folder, { limit: LIST_PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`${WHERE}: could not list ${folder}: ${error.message}`);
    for (const file of data ?? []) names.add(file.name);
    if ((data ?? []).length < LIST_PAGE) return names;
  }
}

/** Keep a file. The same name again replaces it. */
export async function keepBytes(folder: string, name: string, bytes: Uint8Array): Promise<void> {
  if (!plain(folder) || !plain(name)) throw new Error(`not a name to keep media under: ${folder}/${name}`);
  const { error } = await media().upload(`${folder}/${name}`, bytes, { contentType: kindOf(name), upsert: true });
  if (error) throw new Error(`${WHERE}: could not keep ${folder}/${name}: ${error.message}`);
}

/** A kept file, or null when there is none of that name. */
export async function keptBytes(folder: string, name: string): Promise<Uint8Array | null> {
  if (!plain(folder) || !plain(name)) return null;
  const { data, error } = await media().download(`${folder}/${name}`);
  if (error) {
    if (gone(error)) return null;
    throw new Error(`${WHERE}: could not read ${folder}/${name}: ${error.message}`);
  }
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}
