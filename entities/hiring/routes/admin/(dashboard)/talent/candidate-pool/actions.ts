"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runInBackground } from "@/kernel/audit/background";
import { isEmail } from "@/kernel/config/validate";
import { requirePermission } from "@/kernel/identity/access-request";
import { LINKEDIN_NOT_A_LINK, parseLinkInput } from "@/kernel/ui/url";
import { screenApplicationForFamily } from "@/entities/hiring/lib/family-screen";
import { intakeCandidate, uploadIntakeResume, type ResumeUpload } from "@/entities/hiring/lib/intake";
import { ROLE_FAMILIES, type RoleFamilyKey } from "@/entities/hiring/lib/role-families";
import { scoutingRequisitionId } from "@/entities/hiring/lib/scouting";
import { ABOUT_MAX } from "./limits";

// Add candidate on the candidate pool (T1.105): a person the talent team
// scouted, with no job advert behind them. Only a name and an email are
// needed; the CV and the About note are optional. The candidate is filed under
// the scouting requisition for the role family picked (lib/scouting.ts), so
// they show in the pool's All tab and, with a family, in that family's tab.

const FAMILY_KEYS = ROLE_FAMILIES.map((f) => f.key) as [RoleFamilyKey, ...RoleFamilyKey[]];

const optional = (max: number, tooLong: string) =>
  z.string().trim().max(max, tooLong).optional().transform((v) => v || null);

const ScoutedInput = z.object({
  fullName: z.string().trim().min(1, "Full name is required.").max(200, "Keep the name under 200 characters."),
  email: z.string().trim().refine(isEmail, "A valid email is required."),
  phone: optional(50, "That phone number is too long."),
  linkedinUrl: optional(500, "That LinkedIn link is too long.").refine((v) => parseLinkInput(v).ok, LINKEDIN_NOT_A_LINK),
  currentTitle: optional(200, "Keep the title under 200 characters."),
  roleFamily: z.union([z.enum(FAMILY_KEYS), z.literal("")]).optional().transform((v) => v || null),
  about: optional(ABOUT_MAX, `Keep About under ${ABOUT_MAX.toLocaleString("en")} characters.`),
});

export type AddScoutedResult = { ok: true; applicationId: string } | { ok: false; error: string };

const FIELDS = ["fullName", "email", "phone", "linkedinUrl", "currentTitle", "roleFamily", "about"] as const;

export async function addScoutedCandidate(formData: FormData): Promise<AddScoutedResult> {
  const { user: admin } = await requirePermission("hiring.ats");

  // Every field is read as text; a missing one is undefined, never a File.
  const raw = Object.fromEntries(FIELDS.map((k) => {
    const v = formData.get(k);
    return [k, typeof v === "string" ? v : undefined];
  }));
  const parsed = ScoutedInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const input = parsed.data;

  const req = await scoutingRequisitionId(input.roleFamily);
  if (!req.ok) return req;

  const file = formData.get("resume");
  let resume: ResumeUpload | null = null;
  if (file instanceof File && file.size > 0) {
    const uploaded = await uploadIntakeResume(file);
    if (!uploaded.ok) return uploaded;
    resume = uploaded.upload;
  }

  const family = input.roleFamily;
  const result = await intakeCandidate(
    {
      jobRequisitionId: req.id,
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      linkedinUrl: input.linkedinUrl,
      currentTitle: input.currentTitle,
      coverLetter: input.about,
      resume,
    },
    {
      actor: admin.email,
      source: "sourced",
      sourceDetail: "admin_candidate_pool",
      via: "candidate_pool",
      // A scouted candidate never joins the hiring chain, which drafts invites
      // and declines for a live job. With a role family, the CV is rated
      // against that family's ideal profile: the score the pool ranks by.
      // Without one there is nothing to rate the CV against, so no screen runs.
      afterResume: family
        ? (applicationId) =>
            runInBackground("/background/resume-screen/", `application ${applicationId}`, () => screenApplicationForFamily(applicationId, family))
        : undefined,
    },
  );
  if (!result.ok) {
    return result.existingApplicationId
      ? { ok: false, error: `${input.fullName} is already in the pool under this role family.` }
      : { ok: false, error: result.error };
  }
  revalidatePath("/admin/talent/candidate-pool");
  return { ok: true, applicationId: result.applicationId };
}
