import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";
import type { CourseRow } from "../lib/course/rows";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { changeStoredRow, courseTable, keepBytes, keptBytes, keptNames, readStoredRows } = await import("./course-store");

const ANN = "00000000-0000-4000-8000-000000000001";
const BO = "00000000-0000-4000-8000-000000000002";
const course = (title: string) => ({ slug: "kite-repair", title, line: "A line", source: "A source", status: "draft", modules: [] }) as unknown as NonNullable<CourseRow["draft"]>;
const row = (over: Partial<CourseRow> = {}): CourseRow => ({ slug: "kite-repair", published: null, version: 0, published_at: null, published_by: null, draft: null, draft_at: null, draft_by: null, ...over });
const last = () => calls[calls.length - 1];

// What the app asks the table for: the queries, and what it makes of each answer.
describe("the course table, as the app asks for it", () => {
  beforeEach(resetFake);

  it("reads every row, oldest first, and raises a read that failed", async () => {
    script("academy_courses", { data: [row({ version: 2 })] });
    expect(await readStoredRows()).toEqual([row({ version: 2 })]);
    expect(last().columns).toBe("slug, published, version, published_at, published_by, draft, draft_at, draft_by");
    expect(last().ops).toEqual(["select", "order", "order"]);

    script("academy_courses", { error: { message: "timeout" } });
    await expect(readStoredRows()).rejects.toThrow("read failed");
    script("academy_courses", { error: { message: "timeout" } });
    await expect(courseTable.one("kite-repair")).rejects.toThrow("read failed");
  });

  it("adds a row, and says no when the slug has one already", async () => {
    script("academy_courses", { data: null });
    expect(await courseTable.add(row({ draft: course("Kite Repair"), draft_at: "2026-03-04T02:00:00.000Z", draft_by: ANN }))).toBe(true);
    expect(last().payloads[0]).toEqual({ slug: "kite-repair", published: null, version: 0, published_at: null, published_by: null, draft: course("Kite Repair"), draft_at: "2026-03-04T02:00:00.000Z", draft_by: ANN });

    const taken = { message: "duplicate key value violates unique constraint", code: "23505" };
    script("academy_courses", { error: taken });
    expect(await courseTable.add(row())).toBe(false);

    script("academy_courses", { error: { message: "permission denied" } });
    await expect(courseTable.add(row())).rejects.toThrow("could not add a course: permission denied");
  });

  it("writes over a row only while it is as it was seen, and counts what it touched", async () => {
    script("academy_courses", { data: [{ slug: "kite-repair" }] });
    expect(await courseTable.put(row({ version: 3 }), { version: 2, draft_at: "2026-03-04T02:00:00+00:00" })).toBe(true);
    expect(last().filters).toEqual([
      ["eq", "slug", "kite-repair"],
      ["eq", "version", 2],
      ["eq", "draft_at", "2026-03-04T02:00:00+00:00"],
    ]);
    expect(last().ops).toEqual(["update", "eq", "eq", "eq", "select"]);

    script("academy_courses", { data: [] });
    expect(await courseTable.put(row(), { version: 0, draft_at: null })).toBe(false);
    expect(last().filters).toEqual([
      ["eq", "slug", "kite-repair"],
      ["eq", "version", 0],
      ["is", "draft_at", null],
    ]);

    script("academy_courses", { error: { message: "timeout" } });
    await expect(courseTable.put(row(), { version: 0, draft_at: null })).rejects.toThrow("could not save a course: timeout");
  });

  it("removes a row only while it is as it was seen", async () => {
    script("academy_courses", { data: [{ slug: "kite-repair" }] });
    expect(await courseTable.drop("kite-repair", { version: 0, draft_at: null })).toBe(true);
    expect(last().ops).toEqual(["delete", "eq", "eq", "is", "select"]);
    script("academy_courses", { data: [] });
    expect(await courseTable.drop("kite-repair", { version: 1, draft_at: "2026-03-04T02:00:00+00:00" })).toBe(false);
    script("academy_courses", { error: { message: "timeout" } });
    await expect(courseTable.drop("kite-repair", { version: 0, draft_at: null })).rejects.toThrow("could not remove a course: timeout");
  });

  it("changes a row by reading it, then writing over what it read; again when someone got in first", async () => {
    const stored = row({ draft: course("Kite Repair"), draft_at: "2026-03-04T02:00:00+00:00", draft_by: ANN });
    const moved = { ...stored, draft: course("Kite Repair, Bo's"), draft_at: "2026-03-04T02:05:00+00:00", draft_by: BO };
    script("academy_courses", { data: stored }, { data: [] }, { data: moved }, { data: [{ slug: "kite-repair" }] });
    const kept = await changeStoredRow("kite-repair", (r) => ({ ...r!, version: r!.version + 1 }));
    expect(kept).toMatchObject({ version: 1, draft_by: BO });
    expect(calls.map((c) => c.ops[0])).toEqual(["select", "update", "select", "update"]);
    expect(last().filters[2]).toEqual(["eq", "draft_at", "2026-03-04T02:05:00+00:00"]);
  });
});

// The narration the connector makes: what the app asks the bucket for, and what it makes of each answer.
describe("the media the connector keeps, in the academy-media bucket", () => {
  beforeEach(resetFake);
  const bytes = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]);
  const lastFile = () => storageCalls[storageCalls.length - 1];

  it("keeps a film's sound under its course's folder, as an MP3, and replaces one of the same name", async () => {
    scriptStorage("upload", { data: { path: "kite-repair/voice-kr-intro-0123456789ab.mp3" } });
    await keepBytes("kite-repair", "voice-kr-intro-0123456789ab.mp3", bytes);
    expect(lastFile()).toMatchObject({ bucket: "academy-media", op: "upload", args: ["kite-repair/voice-kr-intro-0123456789ab.mp3", bytes, { contentType: "audio/mpeg", upsert: true }] });

    // The note of when the voice service was last asked sits beside the lines already read.
    scriptStorage("upload", { data: { path: "-lines/pace.json" } });
    await keepBytes("-lines", "pace.json", bytes);
    expect(lastFile().args).toEqual(["-lines/pace.json", bytes, { contentType: "application/json", upsert: true }]);

    scriptStorage("upload", { error: { message: "Bucket not found" } });
    await expect(keepBytes("kite-repair", "a.mp3", bytes)).rejects.toThrow("could not keep kite-repair/a.mp3: Bucket not found");
  });

  it("gives a kept file back byte for byte, null when there is none, and raises a read that failed", async () => {
    scriptStorage("download", { data: new Blob([bytes]) });
    expect(await keptBytes("kite-repair", "voice-kr-intro-0123456789ab.mp3")).toEqual(bytes);
    expect(lastFile()).toMatchObject({ bucket: "academy-media", op: "download", args: ["kite-repair/voice-kr-intro-0123456789ab.mp3"] });

    // A missing object, in each of the ways the Storage API has said it.
    for (const error of [{ message: "Object not found", status: 400, statusCode: "404" }, { message: "missing", status: 404 }, { message: "Object not found" }]) {
      scriptStorage("download", { error });
      expect(await keptBytes("kite-repair", "a.mp3")).toBeNull();
    }

    const slow: { message: string; status?: number } = { message: "timeout", status: 504 };
    scriptStorage("download", { error: slow });
    await expect(keptBytes("kite-repair", "a.mp3")).rejects.toThrow("could not read kite-repair/a.mp3: timeout");
  });

  it("lists a folder's names, a page at a time, and raises a list that failed", async () => {
    scriptStorage("list", { data: [{ name: "voice-kr-intro-0123456789ab.mp3" }, { name: "voice-kr-close-ba9876543210.mp3" }] });
    expect(await keptNames("kite-repair")).toEqual(new Set(["voice-kr-intro-0123456789ab.mp3", "voice-kr-close-ba9876543210.mp3"]));
    expect(lastFile().args).toEqual(["kite-repair", { limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } }]);

    scriptStorage("list", { data: Array.from({ length: 1000 }, (_, i) => ({ name: `${i}.mp3` })) }, { data: [{ name: "last.mp3" }] });
    expect((await keptNames("-lines")).size).toBe(1001);
    expect(lastFile().args[1]).toMatchObject({ offset: 1000 });

    scriptStorage("list", { data: [] });
    expect(await keptNames("nothing-yet")).toEqual(new Set());

    scriptStorage("list", { error: { message: "timeout" } });
    await expect(keptNames("kite-repair")).rejects.toThrow("could not list kite-repair: timeout");
  });

  it("never follows a name out of its folder, and never asks the bucket for one", async () => {
    await expect(keepBytes("kite-repair", "../escaped.mp3", bytes)).rejects.toThrow("not a name to keep media under");
    await expect(keepBytes("../elsewhere", "a.mp3", bytes)).rejects.toThrow("not a name to keep media under");
    expect(await keptBytes("kite-repair", "../../other-bucket/a.mp3")).toBeNull();
    expect(await keptBytes("kite-repair/deeper", "a.mp3")).toBeNull();
    expect(await keptNames("..")).toEqual(new Set());
    expect(storageCalls).toEqual([]);
  });
});
