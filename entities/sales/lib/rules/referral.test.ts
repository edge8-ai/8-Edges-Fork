import { describe, expect, it } from "vitest";
import { PROFILE, profileWith } from "../__fixtures__/profile";
import { myReferral, referralFormError, type ReferralForm } from "./referral";

const FORM: ReferralForm = { kind: "fit", subject: "14 Example Street", detail: "Exampleville", name: "Dee Example", mobile: "0491 570 006", email: "", note: "" };
const error = (over: Partial<ReferralForm>, profile = PROFILE) => referralFormError({ ...FORM, ...over }, profile);

describe("referralFormError", () => {
  it("is nothing when there is a subject, a customer and one way to reach them", () => {
    expect(error({})).toBeNull();
    expect(error({ mobile: "", email: "dee@example.com" })).toBeNull();
  });

  it("says what is missing, in the company's own word for a subject", () => {
    expect(error({ subject: " " })).toBe("Add the kitchen and the customer's name.");
    expect(error({ name: "" })).toBe("Add the kitchen and the customer's name.");
    expect(error({ mobile: "" })).toBe("Add the customer's mobile or email, so the sales team can reach them.");
    expect(error({ email: "dee@" })).toBe("Check the customer's email. It looks like name@example.com.");
    expect(error({ kind: "other" })).toBe("Pick what they want.");
  });

  it("refuses one where the company has no source that names who referred them", () => {
    const none = profileWith({ sources: [{ name: "Website" }], requirements: [] });
    expect(error({}, none)).toBe("This pipeline takes no referrals.");
  });
});

describe("myReferral", () => {
  const at = (stage: string) => myReferral({ dealId: "deal-1", kind: "fit", stage }, "14 Example Street, Exampleville", ["Dee Example"], PROFILE);

  it("says where it has got to, in plain words", () => {
    expect(at("survey")).toEqual({ id: "deal-1", subject: "14 Example Street, Exampleville", contacts: ["Dee Example"], kind: "Fitting", stageName: "Survey", outcome: "With the sales team" });
    expect(["ordered", "fitted", "lost"].map((s) => at(s).outcome)).toEqual(["Went ahead", "Went ahead", "Did not go ahead"]);
  });
});
