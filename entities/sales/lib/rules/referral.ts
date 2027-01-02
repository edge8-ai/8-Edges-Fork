import { isWonStage, kindOf, referralSources, stageLabel, stageOf, type KindKey, type SalesProfile, type StageKey } from "../profile";
import { contactKind } from "./party";

// Someone on the team who does not sell passes a customer on. They say who it
// is and what it is about, and afterwards see where their own referrals have
// got to in plain words, without the pipeline.

export type ReferralForm = { kind: KindKey; subject: string; detail: string; name: string; mobile: string; email: string; note: string };

/** Why this referral cannot be sent, or null when it can. */
export function referralFormError(form: ReferralForm, profile: SalesProfile): string | null {
  if (referralSources(profile).length === 0) return "This pipeline takes no referrals.";
  if (!profile.kinds.some((k) => k.key === form.kind)) return "Pick what they want.";
  if (form.subject.trim() === "" || form.name.trim() === "") return `Add the ${profile.subject.one} and the customer's name.`;
  if (form.mobile.trim() === "" && form.email.trim() === "") return "Add the customer's mobile or email, so the sales team can reach them.";
  if (form.email.trim() !== "" && contactKind(form.email) !== "email") return "Check the customer's email. It looks like name@example.com.";
  return null;
}

export type MyReferral = { id: string; subject: string; contacts: string[]; kind: string; stageName: string; outcome: string };

/** One of someone's own referrals, as they see it. */
export function myReferral(o: { dealId: string; kind: KindKey; stage: StageKey }, subject: string, contacts: readonly string[], profile: SalesProfile): MyReferral {
  const outcome = isWonStage(profile, o.stage) ? "Went ahead" : stageOf(profile, o.stage).outcome === "lost" ? "Did not go ahead" : "With the sales team";
  return { id: o.dealId, subject, contacts: [...contacts], kind: kindOf(profile, o.kind).label, stageName: stageLabel(profile, o.stage, o.kind), outcome };
}
