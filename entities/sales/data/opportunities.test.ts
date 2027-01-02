import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { contactRow, dealRow, detailsRow, opportunity, PIPELINE } from "./__fixtures__/records";

// What an opportunity is: a live deal on the profile's pipeline, at a stage and
// of a kind the profile has, with what sales keeps of it. Anything short of
// that is not one, on a page of one and on a list alike.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const crm = vi.hoisted(() => ({ dealOnPipeline: vi.fn(), dealsOnPipeline: vi.fn(), dealsOnPipelineByIds: vi.fn() }));
vi.mock("@/entities/crm", () => crm);
const loadPipeline = vi.hoisted(() => vi.fn());
vi.mock("./pipeline", async (actual) => ({ ...(await actual<typeof import("./pipeline")>()), loadPipeline }));
const people = vi.hoisted(() => ({ peopleOnRecord: vi.fn(), peopleMarketingConsent: vi.fn() }));
vi.mock("@/kernel/identity/team-people", () => people);

const { consentOn, opportunitiesAbout, opportunitiesOn, opportunityOf, opportunityRows, readOpportunity } = await import("./opportunities");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  for (const f of [...Object.values(crm), ...Object.values(people), loadPipeline]) f.mockReset();
  loadPipeline.mockResolvedValue(PIPELINE);
  people.peopleOnRecord.mockResolvedValue(new Map([["p-ann", { name: "Ann Example", archived: false }]]));
  people.peopleMarketingConsent.mockResolvedValue(new Map());
});

describe("opportunityOf", () => {
  it("joins the deal and what sales keeps of it", () => {
    expect(opportunityOf(PIPELINE, dealRow({ stage_id: "st-quoted" }), detailsRow({ kind: "care" }))).toMatchObject({
      dealId: "deal-1",
      stage: { id: "st-quoted", key: "quoted", name: "Quoted" },
      kind: "care",
      subjectId: "sub-1",
      ownerId: "p-ann",
      pipeline: PIPELINE,
    });
  });

  it.each([
    ["there is no deal", null, detailsRow()],
    ["sales keeps nothing of the deal", dealRow(), undefined],
    ["it belongs to another profile", dealRow(), detailsRow({ profile_id: "profile-2" })],
    ["its stage is not the pipeline's", dealRow({ stage_id: "st-elsewhere" }), detailsRow()],
    ["it is at no stage", dealRow({ stage_id: null }), detailsRow()],
    ["its kind is not the profile's", dealRow(), detailsRow({ kind: "repairs" })],
  ])("is none when %s", (_, deal, details) => {
    expect(opportunityOf(PIPELINE, deal, details)).toBeNull();
  });
});

describe("readOpportunity", () => {
  it("reads one on the pipeline of its own profile", async () => {
    script("sales_opportunities", { data: [detailsRow()] });
    crm.dealOnPipeline.mockResolvedValue(dealRow());
    expect(await readOpportunity("deal-1")).toMatchObject({ dealId: "deal-1", stage: { key: "new" } });
    expect(loadPipeline).toHaveBeenCalledWith("profile-1");
    expect(crm.dealOnPipeline).toHaveBeenCalledWith("pipe", "deal-1");
  });

  it("answers nothing for a deal sales keeps nothing of, without asking crm", async () => {
    script("sales_opportunities", { data: [] });
    expect(await readOpportunity("deal-9")).toBeNull();
    expect(crm.dealOnPipeline).not.toHaveBeenCalled();
  });

  it("answers nothing when crm no longer has the deal on the pipeline", async () => {
    script("sales_opportunities", { data: [detailsRow()] });
    crm.dealOnPipeline.mockResolvedValue(null);
    expect(await readOpportunity("deal-1")).toBeNull();
  });

  it("lets a failed read throw", async () => {
    script("sales_opportunities", { error: { message: "connection reset" } });
    await expect(readOpportunity("deal-1")).rejects.toThrow("connection reset");
  });
});

describe("a list of them", () => {
  it("keeps crm's order and leaves out a deal that is not an opportunity", async () => {
    crm.dealsOnPipeline.mockResolvedValue([dealRow({ id: "deal-2" }), dealRow({ id: "deal-x" }), dealRow()]);
    script("sales_opportunities", { data: [detailsRow(), detailsRow({ deal_id: "deal-2" })] });
    expect((await opportunitiesOn(PIPELINE)).map((o) => o.dealId)).toEqual(["deal-2", "deal-1"]);
  });

  it("reads those about a subject, of this profile alone", async () => {
    script("sales_opportunities", { data: [{ deal_id: "deal-1" }] }, { data: [detailsRow()] });
    crm.dealsOnPipelineByIds.mockResolvedValue([dealRow()]);
    expect((await opportunitiesAbout(PIPELINE, ["sub-1", "sub-1"])).map((o) => o.dealId)).toEqual(["deal-1"]);
    expect(calls[0].filters).toEqual([
      ["eq", "profile_id", "profile-1"],
      ["in", "subject_id", ["sub-1"]],
    ]);
    expect(crm.dealsOnPipelineByIds).toHaveBeenCalledWith("pipe", ["deal-1"]);
  });
});

describe("consentOn", () => {
  it("is given only when everyone on file agreed", async () => {
    const two = [{ person_id: "p-1" }, { person_id: "p-2" }, { person_id: null }];
    people.peopleMarketingConsent.mockResolvedValueOnce(new Map([["p-1", "subscribed"], ["p-2", "subscribed"]]));
    expect(await consentOn(two)).toBe("subscribed");
    people.peopleMarketingConsent.mockResolvedValueOnce(new Map([["p-1", "subscribed"]]));
    expect(await consentOn(two)).toBe("unknown");
    people.peopleMarketingConsent.mockResolvedValueOnce(new Map());
    expect(await consentOn([{ person_id: null }])).toBeNull();
  });
});

describe("opportunityRows", () => {
  const SUBJECT = { id: "sub-1", name: "14 Example Street", detail: "Exampleville" };
  const rowsOf = (list: Parameters<typeof opportunityRows>[0]) => opportunityRows(list, "2026-11-27", new Set());

  it("reads nothing for an empty list", async () => {
    expect(await rowsOf([])).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("gives each its subject, contacts, holder and one next step", async () => {
    script("sales_subjects", { data: [SUBJECT] });
    script("sales_subject_contacts", { data: [contactRow({ role: "Owner" })] });
    const [row] = await rowsOf([opportunity()]);
    expect(row).toMatchObject({
      id: "deal-1",
      stageName: "New",
      subject: "14 Example Street",
      subjectDetail: "Exampleville",
      contacts: [{ name: "Dee Example", role: "Owner", personId: "p-customer" }],
      ownerName: "Ann Example",
      step: { text: "Make the first call", due: "2026-11-30", isNew: true },
      mayEmail: false,
    });
  });

  it("counts a lost one's months from the last reply, and offers an email only to someone who agreed", async () => {
    const lost = opportunity({ stage: "lost", status: "lost", details: { next_follow_up_on: null, lost_reason: "No reply", nurture_step: 1, last_activity_at: "2026-11-20T02:00:00.000Z", stage_entered_at: "2026-10-20T02:00:00.000Z" } });
    const answers = () => {
      script("sales_subjects", { data: [SUBJECT] });
      script("sales_subject_contacts", { data: [contactRow()] });
      script("sales_activity", { data: [{ deal_id: "deal-1", occurred_at: "2026-11-20T02:00:00.000Z" }] });
    };
    answers();
    const [asked] = await rowsOf([lost]);
    expect(asked).toMatchObject({ mayEmail: false, step: { how: "Call", text: "Call: Tell them about this season's kitchens.", due: "2027-02-22" } });
    answers();
    people.peopleMarketingConsent.mockResolvedValue(new Map([["p-customer", "subscribed"]]));
    const [agreed] = await rowsOf([lost]);
    expect(agreed).toMatchObject({ mayEmail: true, step: { how: "Email", text: "Email: Send this season's kitchens." } });
  });

  it("leaves out one whose subject is gone", async () => {
    script("sales_subjects", { data: [] });
    script("sales_subject_contacts", { data: [] });
    expect(await rowsOf([opportunity()])).toEqual([]);
  });
});
