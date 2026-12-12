import { randomUUID } from "crypto";
import { companyOs, supabase } from "@/kernel/data/supabase";
import { recordAudit } from "@/kernel/audit/audit";
import { getOrCreatePerson } from "@/kernel/data/company-os";
import { isEmail } from "@/kernel/config/validate";
import { updatePeople } from "@/kernel/identity/writes";
import { parseLinkInput, LINKEDIN_NOT_A_LINK } from "@/kernel/ui/url";
import { getOrCreateApplication, attachApplicationResume } from "./applications";

// Recruiter intake: a candidate entered by someone on the team rather than
// through the careers form. Two screens use it: Add candidates (for an open
// job) and the candidate pool's Add candidate (a scouted person, filed under a
// scouting requisition). Both make the same chain the public apply route
// makes: person → candidate_profile → application → résumé document.

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

export type ResumeUpload = { storagePath: string; mimeType: string | null; byteSize: number; fileName: string };

// Upload one résumé into the private `resumes` bucket under an intake prefix.
// Runs before we know the person/application, so the path is keyed by upload id.
// A draft never saved leaves a file no document names, which the CV sweep
// deletes once it is a week old (entities/hiring/crons/resumes-sweep.ts, MO.3).
export async function uploadIntakeResume(file: File): Promise<{ ok: true; upload: ResumeUpload } | { ok: false; error: string }> {
  if (file.size === 0) return { ok: false, error: "The file is empty." };
  if (file.size > MAX_RESUME_BYTES) return { ok: false, error: "Resume is too large (max 10 MB)." };

  const fileName = (file.name || "resume.pdf").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const storagePath = `admin/intake/${randomUUID()}-${fileName}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  const { error } = await supabase.storage.from("resumes").upload(storagePath, buffer, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (error) return { ok: false, error: `Upload failed: ${error.message}` };
  return { ok: true, upload: { storagePath, mimeType: file.type || null, byteSize: file.size, fileName } };
}

export type IntakeInput = {
  jobRequisitionId: string;
  fullName: string;
  email: string;
  phone?: string | null;
  linkedinUrl?: string | null;
  portfolioUrl?: string | null;
  headline?: string | null;
  currentTitle?: string | null;
  /** Free text about the candidate, kept where an applicant's cover letter goes. */
  coverLetter?: string | null;
  // Already sitting in the `resumes` bucket.
  resume?: ResumeUpload | null;
};

export type IntakeResult =
  | { ok: true; applicationId: string }
  | { ok: false; error: string; existingApplicationId?: string };

export type IntakeOptions = {
  /** Who added the candidate, for the audit row. */
  actor: string;
  source: "recruiter" | "sourced";
  sourceDetail: string;
  /** The screen the audit row names as the way in. */
  via: string;
  /** Run after a résumé is attached; not run when there is none. */
  afterResume?: (applicationId: string) => void;
};

/** Validates, then writes the candidate. A refused field reaches no table. */
export async function intakeCandidate(input: IntakeInput, opts: IntakeOptions): Promise<IntakeResult> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName) return { ok: false, error: "Full name is required." };
  if (!isEmail(email)) return { ok: false, error: "A valid email is required." };
  if (!input.jobRequisitionId) return { ok: false, error: "Pick a position." };
  const linkedin = parseLinkInput(input.linkedinUrl);
  if (!linkedin.ok) return { ok: false, error: LINKEDIN_NOT_A_LINK };
  const portfolio = parseLinkInput(input.portfolioUrl);
  if (!portfolio.ok) return { ok: false, error: "Portfolio isn't a web link. Paste the full address." };

  const { data: req, error: reqErr } = await companyOs.from("job_requisitions").select("id, title")
    .eq("id", input.jobRequisitionId)
    .maybeSingle();
  if (reqErr || !req) return { ok: false, error: reqErr?.message ?? "Job requisition not found." };

  const person = await getOrCreatePerson({
    email,
    name: fullName,
    phone: input.phone?.trim() || null,
    linkedin: linkedin.value,
    source: "recruiter",
  });
  if (!person.ok) return { ok: false, error: person.error };

  // A person can only hold one application per req — surface the duplicate
  // instead of silently reusing it (the recruiter may be re-adding by mistake,
  // and attaching this resume would clobber the existing one).
  const { data: existing, error: existingErr } = await companyOs.from("applications").select("id")
    .eq("person_id", person.id)
    .eq("job_requisition_id", input.jobRequisitionId)
    .maybeSingle();
  if (existingErr) return { ok: false, error: existingErr.message };
  if (existing) {
    return {
      ok: false,
      error: `${fullName} already has an application for ${req.title ?? "this role"}.`,
      existingApplicationId: existing.id as string,
    };
  }

  // Mirror the apply route: tag as job seeker only where no persona is set.
  const { error: personaErr } = await updatePeople({ persona: "job_seeker" })
    .eq("id", person.id)
    .is("persona", null);
  if (personaErr) return { ok: false, error: personaErr.message };

  const profile: Record<string, unknown> = {};
  if (input.headline?.trim()) profile.headline = input.headline.trim();
  if (input.currentTitle?.trim()) profile.current_title = input.currentTitle.trim();
  if (portfolio.value) profile.portfolio_url = portfolio.value;
  if (Object.keys(profile).length > 0) {
    const { error: cpErr } = await companyOs.from("candidate_profile").upsert({ person_id: person.id, ...profile, updated_at: new Date().toISOString() }, { onConflict: "person_id" });
    if (cpErr) return { ok: false, error: cpErr.message };
  }

  const application = await getOrCreateApplication(person.id, input.jobRequisitionId, {
    meta: { job_title: req.title ?? "" },
    coverLetter: input.coverLetter,
    source: opts.source,
    sourceDetail: opts.sourceDetail,
  });
  if (!application.ok) return { ok: false, error: application.error };

  if (input.resume) {
    const doc = await attachApplicationResume(application.id, {
      storagePath: input.resume.storagePath,
      mimeType: input.resume.mimeType,
      byteSize: input.resume.byteSize,
      personName: fullName,
    });
    if (!doc.ok) return { ok: false, error: doc.error };
    opts.afterResume?.(application.id);
  }

  await recordAudit({
    table: "applications",
    recordId: application.id,
    operation: "insert",
    actor: opts.actor,
    newData: {
      person_email: email,
      job_requisition_id: input.jobRequisitionId,
      source: opts.source,
      resume_file: input.resume?.fileName ?? null,
    },
    context: { via: opts.via },
  });
  return { ok: true, applicationId: application.id };
}
