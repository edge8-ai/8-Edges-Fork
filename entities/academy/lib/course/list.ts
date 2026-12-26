// Which of the Academy's courses a learner may see. A course is shown once it
// is published: written "live" in the app's code, or published through the
// connector (lib/course/catalog.ts has both). A course that is only a draft
// is shown where the Academy is being worked on: on a developer's machine, or
// where ACADEMY_DRAFTS=1 is set. It is never shown in production otherwise.
//
// For the server: the browser is handed the one course it is showing, not this
// list.
import { getCourseRow, listCourseRows } from "./catalog";
import type { CourseData } from "./schema";

/** Whether a course that is only a draft is shown here. */
export const showDrafts = (): boolean => process.env.NODE_ENV === "development" || process.env.ACADEMY_DRAFTS === "1";

/** The courses a learner may open, in the catalog's order. */
export async function visibleCourses(drafts: boolean = showDrafts()): Promise<CourseData[]> {
  return (await listCourseRows()).flatMap((r) => r.published ?? (drafts && r.draft ? r.draft : []));
}

/** One course by its slug, if a learner may open it. */
export const findCourse = async (slug: string, drafts: boolean = showDrafts()): Promise<CourseData | undefined> => (await visibleCourses(drafts)).find((c) => c.slug === slug);

/** A course's waiting draft, for someone who may manage the Academy to look through before it is published. */
export const findDraft = async (slug: string): Promise<CourseData | undefined> => (await getCourseRow(slug))?.draft ?? undefined;
