// The Academy's courses as the connector sees them: every course with what
// learners see (published) and the change that is waiting (draft). The rules
// of a sound course are checkCourse's; this file decides what may be saved,
// says in sentences what a draft would change, and publishes.
//
// A course starts in one of two places: written in the app's code
// (content/courses, version 0), or made through the connector. Once anything
// is saved for a course through the connector, its stored row is the course.
import { COURSE_FILES } from "../../content/courses";
import { changeStoredRow, hasMedia, keptNames, readStoredRows } from "../../data/course-store";
import { checkCourse } from "./check";
import { isKeptMedia } from "./media";
import type { CourseRow } from "./rows";
import { Course, type CourseData } from "./schema";
import { oldVoices } from "./voice";

/** The courses written in the app's code, read strictly: a course.json that does not fit stops the app, not a learner halfway. */
const BUILT_IN: CourseData[] = COURSE_FILES.map((f) => Course.parse(f));

const EMPTY = { published: null, version: 0, published_at: null, published_by: null, draft: null, draft_at: null, draft_by: null };

/** A built-in course as a row: a live one is what learners see, a draft one is a waiting change. */
const builtInRow = (c: CourseData): CourseRow => (c.status === "live" ? { ...EMPTY, slug: c.slug, published: c } : { ...EMPTY, slug: c.slug, draft: c });

/** A stored row as it stands now: until it is published through the connector, what learners see is still the code's. */
function current(stored: CourseRow): CourseRow {
  const builtIn = BUILT_IN.find((c) => c.slug === stored.slug);
  return stored.version === 0 && builtIn?.status === "live" ? { ...stored, published: builtIn } : stored;
}

/** Every course: the built-in ones in their order, then those made through the connector. */
export async function listCourseRows(): Promise<CourseRow[]> {
  const stored = await readStoredRows();
  const bySlug = new Map(stored.map((r) => [r.slug, current(r)]));
  return [...BUILT_IN.map((c) => bySlug.get(c.slug) ?? builtInRow(c)), ...stored.filter((r) => !BUILT_IN.some((c) => c.slug === r.slug)).map(current)];
}

export const getCourseRow = async (slug: string): Promise<CourseRow | undefined> => (await listCourseRows()).find((r) => r.slug === slug);

// ---- What a draft would change, in sentences ----

type Module = CourseData["modules"][number];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const named = (m: Module) => `${m.kind}, "${m.title}"`;
const stepName = (s: Module["steps"][number], i: number) => `step ${i + 1} (${s.type}: "${s.title}")`;

/** What publishing `next` would change for learners, a sentence each. Empty when nothing would. */
export function differences(before: CourseData | null, next: CourseData): string[] {
  if (!before) return [`A new course, "${next.title}": ${next.modules.map(named).join("; ")}.`];
  const out: string[] = [];
  if (before.title !== next.title) out.push(`The title changes from "${before.title}" to "${next.title}".`);
  if (before.line !== next.line) out.push(`The line on the course card changes to: "${next.line}"`);
  if (before.source !== next.source) out.push(`The source line changes to: "${next.source}"`);
  for (const m of before.modules) if (!next.modules.some((n) => n.key === m.key)) out.push(`${named(m)} is removed.`);
  next.modules.forEach((n) => {
    const m = before.modules.find((x) => x.key === n.key);
    if (!m) return void out.push(`${named(n)} is added, with ${n.steps.length} step${n.steps.length === 1 ? "" : "s"}.`);
    if (m.kind !== n.kind || m.title !== n.title || m.line !== n.line || m.skill !== n.skill) out.push(`${named(m)}: its heading, line or skill changes.`);
    const longest = Math.max(m.steps.length, n.steps.length);
    for (let i = 0; i < longest; i++) {
      if (!m.steps[i]) out.push(`${named(n)}: ${stepName(n.steps[i], i)} is added.`);
      else if (!n.steps[i]) out.push(`${named(n)}: ${stepName(m.steps[i], i)} is removed.`);
      else if (!same(m.steps[i], n.steps[i])) out.push(`${named(n)}: ${stepName(n.steps[i], i)} changes.`);
    }
  });
  if (!same(before.modules.map((m) => m.key).filter((k) => next.modules.some((n) => n.key === k)), next.modules.map((n) => n.key).filter((k) => before.modules.some((m) => m.key === k)))) out.push("The order of the modules changes.");
  const films = new Set([...Object.keys(before.films ?? {}), ...Object.keys(next.films ?? {})]);
  for (const id of films) {
    const a = before.films?.[id];
    const b = next.films?.[id];
    if (!a) out.push(`The film "${b!.title}" is added.`);
    else if (!b) out.push(`The film "${a.title}" is removed.`);
    else if (!same(a, b)) out.push(`The film "${b.title}" changes.`);
  }
  return out;
}

/**
 * What the person should know before `next` is published: a film whose voice
 * no longer reads its words, and what publishing would do to people already
 * working on the course. A learner's place and ticks are kept in their browser
 * under each module's key and each step's position, so a change to either
 * moves or loses them.
 */
export function warnings(before: CourseData | null, next: CourseData): string[] {
  // A narration that reads words its film no longer has: a learner would hear one thing and read another.
  const out: string[] = oldVoices(next, before).map((id) => `The film "${next.films![id].title}": its words were changed after its narration was made, so the voice still reads the old words. Make its narration again (voice_films) before publishing.`);
  if (!before) return out;
  for (const m of before.modules) {
    const n = next.modules.find((x) => x.key === m.key);
    if (!n) out.push(`${named(m)} is removed: anyone who has done it loses that module from their progress.`);
    else if (!same(m.steps.map((s) => s.type), n.steps.map((s) => s.type))) out.push(`${named(n)}: its steps change in number or order, so someone partway through may find their ticks on different steps.`);
  }
  if (!same(before.modules.map((m) => m.key), next.modules.map((m) => m.key))) out.push("The list of modules changes, so a learner who left partway may be taken back to a different module.");
  return out;
}

// ---- Drafts ----

export type DraftResult = { ok: true; row: CourseRow; differences: string[]; warnings: string[] } | { ok: false; problems: string[] };

/** Every problem that stops a course being saved as a draft. */
async function problemsOf(course: unknown, slug: string): Promise<string[]> {
  // A narration the connector made is in its own keeping, not in the course's folder: asked for only when the course names one.
  const films = Object.values((course as { films?: unknown } | null)?.films ?? {}) as { audio?: { file?: unknown } }[];
  const kept = films.some((f) => typeof f?.audio?.file === "string" && isKeptMedia(f.audio.file)) ? await keptNames(slug) : new Set<string>();
  return checkCourse(course, (name) => (isKeptMedia(name) ? kept.has(name) : hasMedia(slug, name)));
}

async function keepDraft(personId: string, candidate: unknown, now: Date): Promise<DraftResult> {
  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return { ok: false, problems: ["Send the course as one object, in the format the guide describes."] };
  const course: Record<string, unknown> = { ...candidate, status: "draft" };
  const slug = typeof course.slug === "string" ? course.slug : "";
  const problems = await problemsOf(course, slug);
  if (problems.length > 0) return { ok: false, problems };
  const draft = Course.parse(course);
  const existing = await getCourseRow(slug);
  const row = await changeStoredRow(slug, (stored) => ({ ...(stored ?? existing ?? { ...EMPTY, slug }), draft, draft_at: now.toISOString(), draft_by: personId }));
  const kept = current(row!);
  return { ok: true, row: kept, differences: differences(kept.published, draft), warnings: warnings(kept.published, draft) };
}

/** Save a whole course as its draft: a new course, or a full rewrite. Nothing is saved when it has a problem. */
export const saveDraft = (personId: string, course: unknown, now: Date): Promise<DraftResult> => keepDraft(personId, course, now);

/** One edit to a course: its details, one module, or one film. */
export type Change =
  | { part: "details"; value: { title?: string; line?: string; source?: string } }
  | { part: "module"; key: string; value: unknown; before?: string }
  | { part: "film"; key: string; value: unknown };

/** Edit parts of a course and keep the result as its draft. It starts from the waiting draft, or from what is published. */
export async function changeDraft(personId: string, slug: string, changes: Change[], now: Date): Promise<DraftResult> {
  const row = await getCourseRow(slug);
  const base = row?.draft ?? row?.published;
  if (!base) return { ok: false, problems: [`There is no course with the slug "${slug}". Save a whole course first.`] };
  const course: { modules: unknown[]; films?: Record<string, unknown> } & Record<string, unknown> = structuredClone(base);
  for (const c of changes) {
    if (c.part === "details") {
      for (const field of ["title", "line", "source"] as const) if (c.value?.[field] !== undefined) course[field] = c.value[field];
    } else if (c.part === "module") {
      const keyOf = (m: unknown) => (m as { key?: string } | null)?.key;
      const at = course.modules.findIndex((m) => keyOf(m) === c.key);
      if (c.value === null) {
        if (at < 0) return { ok: false, problems: [`There is no module "${c.key}" to remove.`] };
        course.modules.splice(at, 1);
        continue;
      }
      if (keyOf(c.value) !== c.key) return { ok: false, problems: [`The module sent for "${c.key}" has another key. A module's key cannot be changed.`] };
      if (at >= 0 && !c.before) course.modules[at] = c.value;
      else {
        if (at >= 0) course.modules.splice(at, 1);
        const place = c.before ? course.modules.findIndex((m) => keyOf(m) === c.before) : -1;
        if (c.before && place < 0) return { ok: false, problems: [`There is no module "${c.before}" to place "${c.key}" before.`] };
        course.modules.splice(place < 0 ? course.modules.length : place, 0, c.value);
      }
    } else {
      const films = { ...(course.films ?? {}) };
      if (c.value === null) delete films[c.key];
      else films[c.key] = c.value;
      if (Object.keys(films).length > 0) course.films = films;
      else delete course.films;
    }
  }
  return keepDraft(personId, course, now);
}

/** A course's waiting draft with what publishing it would change. */
export async function reviewDraft(slug: string): Promise<{ row: CourseRow; draft: CourseData; differences: string[]; warnings: string[] } | null> {
  const row = await getCourseRow(slug);
  if (!row?.draft) return null;
  return { row, draft: row.draft, differences: differences(row.published, row.draft), warnings: warnings(row.published, row.draft) };
}

/** Throw a draft away. What learners see is untouched. */
export async function discardDraft(slug: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await getCourseRow(slug);
  if (!row?.draft) return { ok: false, error: "This course has no draft." };
  const stored = (await readStoredRows()).some((r) => r.slug === slug);
  if (!stored) return { ok: false, error: "This draft is written in the app's code, not through the connector. Ask whoever looks after the app to remove it." };
  // A course that was only ever a draft goes with it, unless the code has a draft of its own to fall back to.
  await changeStoredRow(slug, (r) => (r && (r.version > 0 || BUILT_IN.some((c) => c.slug === slug && c.status === "live")) ? { ...r, draft: null, draft_at: null, draft_by: null } : null));
  return { ok: true };
}

/** The stored row is no longer the one that was read. */
class DraftMoved extends Error {}

export type PublishResult = { ok: true; row: CourseRow; differences: string[] } | { ok: false; error: string; problems?: string[]; warnings?: string[] };

/** Make a course's draft what learners see. Refused with the warnings unless they are acknowledged. */
export async function publishDraft(personId: string, slug: string, acknowledged: boolean, now: Date): Promise<PublishResult> {
  const row = await getCourseRow(slug);
  if (!row?.draft) return { ok: false, error: "This course has no draft to publish." };
  const live = { ...row.draft, status: "live" as const };
  const problems = await problemsOf(live, slug);
  if (problems.length > 0) return { ok: false, error: "The draft no longer passes the checks. Fix it and save it again.", problems };
  const warn = warnings(row.published, live);
  if (warn.length > 0 && !acknowledged) return { ok: false, error: "The person should hear these warnings before this is published. Tell them each one, and publish again with the warnings acknowledged only if they say to go ahead.", warnings: warn };
  const changed = differences(row.published, live);
  // The draft that was checked above is the one published: if someone saved another in between, stop.
  let kept: CourseRow | null;
  try {
    kept = await changeStoredRow(slug, (stored) => {
      if ((stored?.version ?? 0) !== row.version || (stored?.draft_at ?? null) !== row.draft_at) throw new DraftMoved();
      return { slug, published: live, version: row.version + 1, published_at: now.toISOString(), published_by: personId, draft: null, draft_at: null, draft_by: null };
    });
  } catch (error) {
    if (error instanceof DraftMoved) return { ok: false, error: "This draft was changed by someone else while it was being published. Nothing was published: look through the draft again." };
    throw error;
  }
  return { ok: true, row: kept!, differences: changed };
}
