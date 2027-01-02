"use server";

import { revalidatePath } from "next/cache";
import { runInBackground } from "@/kernel/audit/background";
import { requirePermission } from "@/kernel/identity/access-request";
import { intakeCandidate, uploadIntakeResume, type IntakeInput, type IntakeResult, type ResumeUpload } from "@/entities/hiring/lib/intake";
import { extractResumeFields, type ExtractedCandidate } from "@/entities/hiring/lib/resume-extract";
import { screenNewApplication } from "@/entities/hiring/lib/chain/entry";

// Recruiter intake actions: add candidates by hand or from a batch of resumes.
// Both paths converge on createCandidate, and it on the hiring intake
// (entities/hiring/lib/intake.ts) — person → candidate_profile → application →
// resume document — the same chain the public apply route uses.

// One resume in, one draft out: store the file, then extract fields with Claude.
// A failed extraction still returns the stored upload so the recruiter can fill
// the fields by hand without re-uploading.
export type DraftResult =
  | { ok: true; upload: ResumeUpload; fields: ExtractedCandidate | null; extractError: string | null }
  | { ok: false; error: string };

export async function extractResumeDraft(formData: FormData): Promise<DraftResult> {
  await requirePermission("hiring.ats");

  const file = formData.get("resume");
  if (!(file instanceof File)) return { ok: false, error: "Choose a file first." };

  const uploaded = await uploadIntakeResume(file);
  if (!uploaded.ok) return uploaded;

  const extracted = await extractResumeFields(uploaded.upload.storagePath, uploaded.upload.mimeType);
  return {
    ok: true,
    upload: uploaded.upload,
    fields: extracted.ok ? extracted.fields : null,
    extractError: extracted.ok ? null : extracted.error,
  };
}

export type CreateCandidateInput = Omit<IntakeInput, "coverLetter">;

export type CreateCandidateResult = IntakeResult;

// Manual tab: the resume arrives as a file alongside the fields.
export async function createCandidateWithFile(
  input: Omit<CreateCandidateInput, "resume">,
  formData: FormData,
): Promise<CreateCandidateResult> {
  await requirePermission("hiring.ats");
  const file = formData.get("resume");
  let resume: ResumeUpload | null = null;
  if (file instanceof File && file.size > 0) {
    const uploaded = await uploadIntakeResume(file);
    if (!uploaded.ok) return uploaded;
    resume = uploaded.upload;
  }
  return createCandidate({ ...input, resume });
}

export async function createCandidate(input: CreateCandidateInput): Promise<CreateCandidateResult> {
  const { user: admin } = await requirePermission("hiring.ats");
  const result = await intakeCandidate(input, {
    actor: admin.email,
    source: "recruiter",
    sourceDetail: "admin_add_candidates",
    via: "add_candidates",
    // AI screen runs after the response, exactly like the apply route.
    afterResume: (applicationId) =>
      runInBackground("/background/resume-screen/", `application ${applicationId}`, () => screenNewApplication(applicationId)),
  });
  if (result.ok) revalidatePath("/admin/talent/applications");
  return result;
}
