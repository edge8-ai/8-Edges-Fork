import { beforeEach, describe, expect, it, vi } from "vitest";
import { kiteRepair } from "./__fixtures__/courses";
import { changeDraft, discardDraft, getCourseRow, listCourseRows, publishDraft, reviewDraft, saveDraft } from "./catalog";
import { findCourse, findDraft, visibleCourses } from "./list";

const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("./rows-in-memory").memoryStore> }));
// The store is a database table and a bucket; these tests are about neither, so they keep both in memory.
vi.mock("../../content/courses", async () => {
  const { flyingAKite, kiteRepair } = await import("./__fixtures__/courses");
  return { COURSE_FILES: [flyingAKite, kiteRepair] };
});
vi.mock("../../data/course-store", async () => {
  kept.store = (await import("./rows-in-memory")).memoryStore();
  return kept.store.module;
});

const ADMIN = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-03-04T02:00:00.000Z");

/** A whole, sound course under another name: the draft's modules. */
const sample = (): Record<string, unknown> => ({ ...structuredClone(kiteRepair), slug: "sample-course", title: "Sample Course" });
const modulesOf = (c: Record<string, unknown>) => c.modules as { key: string; title: string; skill?: string; steps: { type: string }[] }[];

// Every test starts with nothing made through the connector.
beforeEach(() => kept.store.reset());

describe("the catalog", () => {
  it("starts as the courses written in the code: a live one published, a draft one waiting", async () => {
    const rows = await listCourseRows();
    expect(rows.map((r) => r.slug)).toEqual(["flying-a-kite", "kite-repair"]);
    expect(rows[0]).toMatchObject({ version: 0, draft: null });
    expect(rows[0].published?.title).toBe("Flying a Kite");
    expect(rows[1].published).toBeNull();
    expect(rows[1].draft?.title).toBe("Kite Repair");
  });

  it("saves a new course as a draft learners do not see", async () => {
    const result = await saveDraft(ADMIN, { ...sample(), status: "live" }, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.row.draft?.status).toBe("draft");
    expect(result.row).toMatchObject({ published: null, version: 0, draft_by: ADMIN, draft_at: NOW.toISOString() });
    expect(result.differences[0]).toContain('A new course, "Sample Course"');
    expect(result.warnings).toEqual([]);
    expect(await findCourse("sample-course", false)).toBeUndefined();
    expect((await findDraft("sample-course"))?.title).toBe("Sample Course");
  });

  it("saves nothing when the course has a problem, and says what", async () => {
    const course = sample();
    const skill = modulesOf(course).find((m) => m.skill)!;
    skill.steps = skill.steps.filter((s) => s.type !== "quiz");
    const result = await saveDraft(ADMIN, course, NOW);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.problems.join(" ")).toContain("has no quiz");
    expect(await getCourseRow("sample-course")).toBeUndefined();
    expect(await saveDraft(ADMIN, "a course", NOW)).toMatchObject({ ok: false });
  });

  it("publishes a draft: learners see it, as version 1, and the draft is gone", async () => {
    await saveDraft(ADMIN, sample(), NOW);
    const result = await publishDraft(ADMIN, "sample-course", false, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.row).toMatchObject({ version: 1, draft: null, published_by: ADMIN });
    expect((await findCourse("sample-course", false))?.status).toBe("live");
    expect((await visibleCourses(false)).map((c) => c.slug)).toEqual(["flying-a-kite", "sample-course"]);
    expect(await publishDraft(ADMIN, "sample-course", false, NOW)).toMatchObject({ ok: false, error: "This course has no draft to publish." });
  });

  it("changes one part and leaves the rest, and what learners see, as it was", async () => {
    await saveDraft(ADMIN, sample(), NOW);
    await publishDraft(ADMIN, "sample-course", false, NOW);
    const result = await changeDraft(ADMIN, "sample-course", [{ part: "details", value: { line: "A new line for the card." } }], NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.differences).toEqual(['The line on the course card changes to: "A new line for the card."']);
    expect(result.warnings).toEqual([]);
    expect((await findCourse("sample-course", false))?.line).toBe(kiteRepair.line);
    expect(result.row.draft?.modules).toEqual(result.row.published?.modules);
    expect((await reviewDraft("sample-course"))?.differences).toEqual(result.differences);
  });

  it("warns before a change that moves people's progress, and publishes it only when told to", async () => {
    await saveDraft(ADMIN, sample(), NOW);
    await publishDraft(ADMIN, "sample-course", false, NOW);
    const result = await changeDraft(ADMIN, "sample-course", [{ part: "module", key: "the-string", value: null }], NOW);
    // The film the removed module showed is no longer shown anywhere, so the checks refuse the course.
    expect(result).toMatchObject({ ok: false });
    const both = await changeDraft(ADMIN, "sample-course", [{ part: "module", key: "the-string", value: null }, { part: "film", key: "kr-string", value: null }], NOW);
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    expect(both.warnings.join(" ")).toContain("is removed: anyone who has done it");
    expect(await publishDraft(ADMIN, "sample-course", false, NOW)).toMatchObject({ ok: false, warnings: both.warnings });
    expect((await findCourse("sample-course", false))?.modules.some((m) => m.key === "the-string")).toBe(true);
    expect(await publishDraft(ADMIN, "sample-course", true, NOW)).toMatchObject({ ok: true });
    expect((await findCourse("sample-course", false))?.modules.some((m) => m.key === "the-string")).toBe(false);
  });

  it("refuses a module sent under another key, or placed before one that is not there", async () => {
    await saveDraft(ADMIN, sample(), NOW);
    const string = modulesOf(sample()).find((m) => m.key === "the-string")!;
    expect(await changeDraft(ADMIN, "sample-course", [{ part: "module", key: "other", value: string }], NOW)).toMatchObject({ ok: false });
    expect(await changeDraft(ADMIN, "sample-course", [{ part: "module", key: "the-string", value: string, before: "nowhere" }], NOW)).toMatchObject({ ok: false });
    const moved = await changeDraft(ADMIN, "sample-course", [{ part: "module", key: "the-string", value: string, before: "the-frame" }], NOW);
    expect(moved.ok && moved.row.draft?.modules.map((m) => m.key).indexOf("the-string")).toBe(1);
    expect(await changeDraft(ADMIN, "no-such-course", [{ part: "details", value: { title: "x" } }], NOW)).toMatchObject({ ok: false });
  });

  it("throws away a draft made through the connector, never one written in the code", async () => {
    await saveDraft(ADMIN, sample(), NOW);
    expect(await discardDraft("sample-course")).toEqual({ ok: true });
    expect(await getCourseRow("sample-course")).toBeUndefined();
    expect(await discardDraft("kite-repair")).toMatchObject({ ok: false });
    expect(await discardDraft("flying-a-kite")).toEqual({ ok: false, error: "This course has no draft." });
  });

  it("keeps a built-in course the code's until a change to it is published", async () => {
    const result = await changeDraft(ADMIN, "flying-a-kite", [{ part: "details", value: { line: "Changed through the connector." } }], NOW);
    expect(result.ok).toBe(true);
    const waiting = await getCourseRow("flying-a-kite");
    expect(waiting).toMatchObject({ version: 0 });
    expect(waiting?.published?.line).not.toBe("Changed through the connector.");
    expect(await discardDraft("flying-a-kite")).toEqual({ ok: true });
    expect((await getCourseRow("flying-a-kite"))?.draft).toBeNull();
    await changeDraft(ADMIN, "flying-a-kite", [{ part: "details", value: { line: "Changed through the connector." } }], NOW);
    expect(await publishDraft(ADMIN, "flying-a-kite", false, NOW)).toMatchObject({ ok: true });
    expect((await findCourse("flying-a-kite", false))?.line).toBe("Changed through the connector.");
    expect((await getCourseRow("flying-a-kite"))?.version).toBe(1);
  });

  it("publishes the code's own draft through the connector", async () => {
    expect(await publishDraft(ADMIN, "kite-repair", false, NOW)).toMatchObject({ ok: true });
    expect((await findCourse("kite-repair", false))?.status).toBe("live");
  });
});
