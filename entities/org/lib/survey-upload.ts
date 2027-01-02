// Where a survey's file answers go. The public runner cannot send the file
// through the app (Vercel refuses a body over about 4.5 MB, so phone photos of
// ID cards failed though the form promises 10 MB), so it sends the file's type
// and size, gets a one-time signed upload URL, and the browser PUTs the file
// straight to storage. The buckets enforce the same size and type limits, so
// bytes that ignore this answer are still held to them.
//
// Nobody is signed in here, so the survey is the guard: a URL is signed only
// for a published survey's own `file` question, into that question's private
// bucket, at a path this module makes. A caller chooses neither the bucket nor
// the path, which is why the signing lives here and not beside the route.
import { randomUUID } from "node:crypto";
import { supabase } from "@/kernel/data/supabase";
import { surveyField, surveyForUpload } from "./survey-definitions";
import type { FieldConfig } from "./surveys-schema";

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const DEFAULT_ACCEPT = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

type SurveyUploadAnswer = { ok: true; path: string; url: string } | { ok: false; status: 400 | 410 | 500; error: string };

const refuse = (status: 400 | 410 | 500, error: string): SurveyUploadAnswer => ({ ok: false, status, error });
const FAILED = refuse(500, "Upload failed. Try again.");

/** A one-time upload URL for one file answer, or why there is none, with the HTTP status that says so. */
export async function signSurveyUpload(slug: string, file: { fieldId: string; type: string; size: number }): Promise<SurveyUploadAnswer> {
  // The survey must exist, be published, and own a `file` question with this
  // id. A failed read is not a closed survey: it says to try again.
  const { data: survey, error: surveyError } = await surveyForUpload(slug);
  if (surveyError) {
    console.error("[survey upload] surveys read failed:", surveyError.message);
    return FAILED;
  }
  if (!survey || survey.archived_at || survey.status !== "published") return refuse(410, "Survey not accepting responses.");

  const { data: field, error: fieldError } = await surveyField(survey.id, file.fieldId);
  if (fieldError) {
    console.error("[survey upload] survey_fields read failed:", fieldError.message);
    return FAILED;
  }
  if (!field || field.type !== "file") return refuse(400, "Not a file question.");

  const config: FieldConfig = field.config ?? {};
  const accept = config.accept && config.accept.length > 0 ? config.accept : DEFAULT_ACCEPT;
  const maxBytes = config.max_bytes ?? DEFAULT_MAX_BYTES;
  if (!accept.includes(file.type)) return refuse(400, "Unsupported file type.");
  if (file.size > maxBytes) return refuse(400, `File is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB).`);

  const path = `${slug}/${file.fieldId}/${randomUUID()}.${EXT[file.type] ?? "bin"}`;
  const { data: signed, error: signError } = await supabase.storage.from(config.bucket || "survey-uploads").createSignedUploadUrl(path);
  if (signError || !signed?.signedUrl) {
    console.error("[survey upload] sign failed:", signError?.message);
    return FAILED;
  }
  return { ok: true, path, url: signed.signedUrl };
}
