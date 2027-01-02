import { mustPages } from "@/kernel/data/read";
import { referralSources } from "../lib/profile";
import { myReferral, referralFormError, type MyReferral, type ReferralForm } from "../lib/rules/referral";
import { salesDb } from "./db";
import { addOpportunity, type NewOpportunityResult } from "./new-opportunity";
import { opportunitiesOn } from "./opportunities";
import type { SalesPipeline } from "./pipeline";
import { contactsOf, subjectLine, subjectsById } from "./subjects";

/** Passes a customer on to the sales team, in the name of the teammate who refers them. */
export async function referCustomer(pipeline: SalesPipeline, form: ReferralForm, by: { email: string; personId: string; name: string }, today: string): Promise<NewOpportunityResult> {
  const { profile } = pipeline;
  const error = referralFormError(form, profile);
  if (error) return { ok: false, error };
  const [email, mobile] = [form.email.trim(), form.mobile.trim()];
  return addOpportunity(
    pipeline,
    {
      kind: form.kind,
      subject: form.subject,
      detail: form.detail,
      contacts: [{ name: form.name, contact: email || mobile, role: "", ...(email && mobile ? { mobile } : {}) }],
      source: referralSources(profile)[0],
      referrer: by.name,
      referrerPersonId: by.personId,
      note: form.note,
    },
    by,
    today,
  );
}

/** What someone has referred, newest first. Nothing else about the pipeline is in it. */
export async function referralsOf(pipeline: SalesPipeline, personId: string): Promise<MyReferral[]> {
  const rows = await mustPages<{ deal_id: string }>("[sales] someone's referrals", (from, to) =>
    salesDb.from("sales_opportunities").select("deal_id").eq("profile_id", pipeline.profileId).eq("referrer_person_id", personId).order("deal_id").range(from, to),
  );
  if (rows.length === 0) return [];
  const theirs = new Set(rows.map((r) => r.deal_id));
  const mine = (await opportunitiesOn(pipeline)).filter((o) => theirs.has(o.dealId));
  const ids = mine.map((o) => o.subjectId);
  const [subjects, contacts] = await Promise.all([subjectsById(ids), contactsOf(ids)]);
  return mine.flatMap((o) => {
    const subject = subjects.get(o.subjectId);
    if (!subject) return [];
    const names = (contacts.get(o.subjectId) ?? []).map((c) => c.name);
    return [myReferral({ dealId: o.dealId, kind: o.kind, stage: o.stage.key }, subjectLine(subject), names, pipeline.profile)];
  });
}
