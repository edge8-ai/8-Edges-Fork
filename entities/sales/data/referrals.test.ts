import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { contactRow, opportunity, PIPELINE } from "./__fixtures__/records";
import type { Opportunity } from "./opportunities";

// Someone on the team who does not sell passes a customer on, and sees where
// their own referrals have got to, and nobody else's.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const { all, addOpportunity } = vi.hoisted(() => ({ all: [] as Opportunity[], addOpportunity: vi.fn() }));
vi.mock("./opportunities", () => ({ opportunitiesOn: async () => all }));
vi.mock("./new-opportunity", () => ({ addOpportunity }));

const { referCustomer, referralsOf } = await import("./referrals");

const CY = { email: "cy@example.test", personId: "p-cy", name: "Cy Example" };
const FORM = { kind: "fit", subject: "14 Example Street", detail: "Exampleville", name: "Dee Example", mobile: "0491 570 158", email: "", note: "Met at the showroom" };
const contactGiven = () => addOpportunity.mock.calls.at(-1)![1].contacts as unknown[];

beforeEach(() => {
  resetFake();
  all.length = 0;
  addOpportunity.mockReset().mockResolvedValue({ ok: true, dealId: "deal-1", assignedTo: "p-ann" });
});

describe("referCustomer", () => {
  it("adds it as a referral in the teammate's name, by the usual turn order", async () => {
    expect(await referCustomer(PIPELINE, FORM, CY, "2026-11-27")).toMatchObject({ ok: true });
    expect(addOpportunity).toHaveBeenCalledWith(
      PIPELINE,
      {
        kind: "fit",
        subject: "14 Example Street",
        detail: "Exampleville",
        contacts: [{ name: "Dee Example", contact: "0491 570 158", role: "" }],
        source: "Referral",
        referrer: "Cy Example",
        referrerPersonId: "p-cy",
        note: "Met at the showroom",
      },
      CY,
      "2026-11-27",
    );
  });

  it("keeps the mobile beside the email when both are given", async () => {
    await referCustomer(PIPELINE, { ...FORM, email: " dee@example.test " }, CY, "2026-11-27");
    expect(contactGiven()).toEqual([{ name: "Dee Example", contact: "dee@example.test", role: "", mobile: "0491 570 158" }]);
  });

  it("refuses a form that is not filled in, adding nothing", async () => {
    expect(await referCustomer(PIPELINE, { ...FORM, mobile: "" }, CY, "2026-11-27")).toMatchObject({ ok: false });
    expect(addOpportunity).not.toHaveBeenCalled();
  });
});

describe("referralsOf", () => {
  it("lists the viewer's own in plain words, newest first, and nothing else of the pipeline", async () => {
    all.push(opportunity({ dealId: "deal-3", stage: "ordered" }), opportunity({ dealId: "deal-2" }), opportunity({ dealId: "deal-1", stage: "lost" }));
    script("sales_opportunities", { data: [{ deal_id: "deal-1" }, { deal_id: "deal-3" }] });
    script("sales_subjects", { data: [{ id: "sub-1", name: "14 Example Street", detail: "Exampleville" }] });
    script("sales_subject_contacts", { data: [contactRow()] });
    const shared = { subject: "14 Example Street, Exampleville", contacts: ["Dee Example"], kind: "Fitting" };
    expect(await referralsOf(PIPELINE, "p-cy")).toEqual([
      { id: "deal-3", ...shared, stageName: "Ordered", outcome: "Went ahead" },
      { id: "deal-1", ...shared, stageName: "Not now", outcome: "Did not go ahead" },
    ]);
    expect(calls[0].filters).toEqual([["eq", "profile_id", "profile-1"], ["eq", "referrer_person_id", "p-cy"]]);
  });

  it("reads nothing more when they have referred nobody", async () => {
    script("sales_opportunities", { data: [] });
    expect(await referralsOf(PIPELINE, "p-cy")).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});
