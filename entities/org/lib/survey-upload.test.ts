import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";

// I2.332.3. Anyone with a survey's link can ask for an upload URL, so what is
// refused, and where the file may go, is the whole guard.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { signSurveyUpload } from "./survey-upload";

const photo = { fieldId: "f1", type: "image/jpeg", size: 2_000_000 };
const published = { id: "s1", status: "published", archived_at: null };
const question = { id: "f1", type: "file", config: { bucket: "id-documents" } };

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("signSurveyUpload", () => {
  it("signs an upload into the question's own bucket, under the survey and the question", async () => {
    script("surveys", { data: published });
    script("survey_fields", { data: question });
    scriptStorage("createSignedUploadUrl", { data: { signedUrl: "https://storage.test/put" } });
    const answer = await signSurveyUpload("pulse", photo);
    expect(answer).toMatchObject({ ok: true, url: "https://storage.test/put" });
    expect(storageCalls).toHaveLength(1);
    expect(storageCalls[0].bucket).toBe("id-documents");
    expect(storageCalls[0].args[0]).toMatch(/^pulse\/f1\/[0-9a-f-]{36}\.jpg$/);
    // The question is looked up inside this survey, never by its id alone.
    expect(calls.find((c) => c.table === "survey_fields")?.filters).toEqual([["eq", "id", "f1"], ["eq", "survey_id", "s1"]]);
  });

  it.each([
    ["no such survey", null],
    ["a draft", { ...published, status: "draft" }],
    ["an archived survey", { ...published, archived_at: "2026-12-01" }],
  ])("refuses %s, and signs nothing", async (_name, survey) => {
    script("surveys", { data: survey });
    expect(await signSurveyUpload("pulse", photo)).toEqual({ ok: false, status: 410, error: "Survey not accepting responses." });
    expect(storageCalls).toHaveLength(0);
  });

  it.each([
    ["a question of another survey", null, photo, "Not a file question."],
    ["a question that takes no file", { ...question, type: "text" }, photo, "Not a file question."],
    ["a type the question does not take", question, { ...photo, type: "text/html" }, "Unsupported file type."],
    ["a file over the limit", question, { ...photo, size: 11 * 1024 * 1024 }, "File is too large (max 10 MB)."],
  ])("refuses %s, and signs nothing", async (_name, field, file, error) => {
    script("surveys", { data: published });
    script("survey_fields", { data: field });
    expect(await signSurveyUpload("pulse", file)).toEqual({ ok: false, status: 400, error });
    expect(storageCalls).toHaveLength(0);
  });

  it("says to try again when a read fails, rather than that the survey is closed", async () => {
    const tryAgain = { ok: false, status: 500, error: "Upload failed. Try again." };
    script("surveys", { error: { message: "db down" } }, { data: published });
    script("survey_fields", { error: { message: "db down" } });
    expect(await signSurveyUpload("pulse", photo)).toEqual(tryAgain);
    expect(await signSurveyUpload("pulse", photo)).toEqual(tryAgain);
    expect(storageCalls).toHaveLength(0);
  });
});
