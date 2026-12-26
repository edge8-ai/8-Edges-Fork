import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { NO_ONE_TO_REACH } from "../lib/rules/party";
import { contactRow, opportunity, PIPELINE } from "./__fixtures__/records";
import type { NewOpportunity } from "./new-opportunity";
import type { OnRota } from "./rota";

// Adding an opportunity: who it goes to, and that a save is all or nothing. The
// deal, the contacts and the subject are other modules' and are faked; who takes
// it is worked out by the real rules, from the rota and what the subject has had.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const crm = vi.hoisted(() => ({ createDeal: vi.fn(), removeNewDeal: vi.fn() }));
vi.mock("@/entities/crm", () => crm);
vi.mock("@/entities/time-off", () => ({ whoIsOut: vi.fn() }));
const people = vi.hoisted(() => ({ addContacts: vi.fn(), pickedPeople: vi.fn(), withPersonOnFile: vi.fn() }));
vi.mock("./contacts", () => people);
const subjects = vi.hoisted(() => ({ subjectAt: vi.fn(), subjectIdFor: vi.fn() }));
vi.mock("./subjects", async (actual) => ({ ...(await actual<typeof import("./subjects")>()), ...subjects }));
const { there, rota } = vi.hoisted(() => ({ there: [] as unknown[], rota: { away: [] as string[], on: {} as OnRota } }));
vi.mock("./opportunities", () => ({ opportunitiesOn: async () => there }));
vi.mock("./rota", async (actual) => ({ ...(await actual<typeof import("./rota")>()), awayToday: async () => rota.away, onRota: async () => rota.on }));
vi.mock("./follow-ups", () => ({ holidaysAround: async () => new Set<string>() }));

const { addOpportunity } = await import("./new-opportunity");

const FRIDAY = "2026-11-27";
const BO = { email: "bo@example.test", personId: "p-bo" };
const NOT_SAVED = "The opportunity was not saved. Please try again.";
const DEE = { name: "Dee Example", contact: "dee@example.test", role: "Owner" };
const form = (over: Partial<NewOpportunity> = {}): NewOpportunity => ({ kind: "fit", subject: "14 Example Street", detail: "Exampleville", contacts: [DEE], source: "Website", referrer: "", note: "", ...over });
const add = (over: Partial<NewOpportunity> = {}) => addOpportunity(PIPELINE, form(over), BO, FRIDAY);

const person = (id: string) => ({ id, name: id });
const onRota = (fit: string[], care: string[] = [], chosen: string | null = null): OnRota => ({ fit: { people: fit.map(person), chosen }, care: { people: care.map(person), chosen: null } });
const dealGiven = () => crm.createDeal.mock.calls[0][0] as Record<string, unknown>;
const inserted = () => calls.find((c) => c.table === "sales_opportunities" && c.ops.includes("insert"))?.payloads[0] as Record<string, unknown>;
const contactsTakenBack = () => calls.filter((c) => c.table === "sales_subject_contacts" && c.ops.includes("delete"));
const onFile = (contacts = [contactRow()]) => subjects.subjectAt.mockResolvedValue({ id: "sub-1", name: "14 Example Street", detail: "Exampleville", contacts });

beforeEach(() => {
  resetFake();
  for (const f of [...Object.values(crm), ...Object.values(people), ...Object.values(subjects)]) f.mockReset();
  there.length = 0;
  rota.away = [];
  rota.on = onRota([]);
  crm.createDeal.mockResolvedValue({ ok: true, id: "deal-new" });
  crm.removeNewDeal.mockResolvedValue(undefined);
  people.pickedPeople.mockResolvedValue(new Map());
  people.withPersonOnFile.mockImplementation(async (contacts: unknown[]) => contacts);
  people.addContacts.mockResolvedValue([contactRow({ id: "link-a" }), contactRow({ id: "link-b", person_id: null, name: "Eli Example" })]);
  subjects.subjectAt.mockResolvedValue(null);
  subjects.subjectIdFor.mockResolvedValue("sub-1");
  script("sales_opportunities", {});
  script("sales_subject_contacts", {}, {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("what is saved", () => {
  it("is a deal at the first stage, with what sales keeps beside it", async () => {
    expect(await add({ note: " Wants it by summer " })).toEqual({ ok: true, dealId: "deal-new", assignedTo: null });
    expect(crm.createDeal).toHaveBeenCalledWith(
      { pipeline_id: "pipe", stage_id: "st-new", title: "14 Example Street, Exampleville", person_id: "p-customer", company_id: null, owner_id: null, source: "Website" },
      { movedBy: "bo@example.test", note: "New opportunity" },
    );
    expect(inserted()).toEqual({
      deal_id: "deal-new",
      profile_id: "profile-1",
      kind: "fit",
      subject_id: "sub-1",
      source: "Website",
      referrer_name: null,
      referrer_person_id: null,
      asked_for_person_id: null,
      note: "Wants it by summer",
      next_step: "Make the first call",
      next_follow_up_on: "2026-11-30",
      created_by: "p-bo",
    });
  });

  it("is with a company when nobody on it is a person", async () => {
    people.addContacts.mockResolvedValue([contactRow({ person_id: null, company_id: "co-1" })]);
    await add();
    expect(dealGiven()).toMatchObject({ person_id: null, company_id: "co-1" });
  });

  it("keeps who referred them, and a teammate who did", async () => {
    await add({ source: "Referral", referrer: "Cy Example", referrerPersonId: "p-cy" });
    expect(inserted()).toMatchObject({ source: "Referral", referrer_name: "Cy Example", referrer_person_id: "p-cy" });
  });

  it("drops a referrer left from another source", async () => {
    await add({ source: "Phone", referrer: "Cy Example", referrerPersonId: "p-cy" });
    expect(inserted()).toMatchObject({ source: "Phone", referrer_name: null, referrer_person_id: null });
  });
});

describe("what is refused, writing nothing", () => {
  it.each<[string, Partial<NewOpportunity>, string]>([
    ["no source", { source: "" }, "Pick a source."],
    ["a referral with nobody named", { source: "Referral" }, "Add who referred them."],
    ["a kind the profile does not have", { kind: "repairs" }, "Pick a kind."],
    ["nothing it is about", { subject: "  " }, "Add the kitchen."],
    ["nobody who can be reached", { contacts: [{ name: "Dee Example", contact: "", role: "" }] }, NO_ONE_TO_REACH],
    ["someone picked who is no longer on file", { contacts: [{ ...DEE, personId: "p-gone" }] }, "Someone picked from contacts is no longer on file. Remove them and pick again."],
  ])("%s", async (_, over, error) => {
    expect(await add(over)).toEqual({ ok: false, error });
    expect(people.addContacts).not.toHaveBeenCalled();
    expect(crm.createDeal).not.toHaveBeenCalled();
    expect(inserted()).toBeUndefined();
  });
});

describe("who it goes to", () => {
  const openWith = (ownerId: string) => there.push(opportunity({ dealId: "deal-open", stage: "quoted", ownerId }));
  const lostWith = (ownerId: string) => there.push(opportunity({ dealId: "deal-lost", stage: "lost", ownerId, status: "lost", closedAt: "2026-11-26T02:00:00.000Z" }));

  it("is the next in turn, or whoever is chosen to take every new one", async () => {
    rota.on = onRota(["p-ann", "p-cy"]);
    there.push(opportunity({ dealId: "deal-last", subjectId: "sub-9", ownerId: "p-ann" }));
    expect(await add()).toMatchObject({ assignedTo: "p-cy" });
    script("sales_opportunities", {});
    rota.on = onRota(["p-ann", "p-cy"], [], "p-ann");
    expect(await add()).toMatchObject({ assignedTo: "p-ann" });
  });

  it("is whoever has an open one on the subject, whatever its kind", async () => {
    rota.on = onRota(["p-ann"], ["p-bo"]);
    openWith("p-ann");
    onFile();
    expect(await add({ kind: "care" })).toMatchObject({ assignedTo: "p-ann" });
    expect(dealGiven()).toMatchObject({ owner_id: "p-ann" });
  });

  it("goes by turn while the holder is away, or once they are on no rota", async () => {
    rota.on = onRota(["p-ann"], ["p-bo"]);
    rota.away = ["p-ann"];
    openWith("p-ann");
    onFile();
    expect(await add({ kind: "care" })).toMatchObject({ assignedTo: "p-bo" });
    script("sales_opportunities", {});
    rota.away = [];
    rota.on = onRota([], ["p-bo"]);
    expect(await add({ kind: "care" })).toMatchObject({ assignedTo: "p-bo" });
  });

  it("is whoever had a returning one last, unless someone has one open", async () => {
    rota.on = onRota(["p-bo", "p-ann"], ["p-cy"]);
    lostWith("p-ann");
    onFile();
    expect(await add()).toMatchObject({ assignedTo: "p-ann" });
    script("sales_opportunities", {});
    openWith("p-cy");
    expect(await add()).toMatchObject({ assignedTo: "p-cy" });
  });

  it("is the person the customer asked for before anyone, and keeps who that was", async () => {
    rota.on = onRota(["p-ann", "p-bo"]);
    openWith("p-ann");
    onFile();
    expect(await add({ askedFor: "p-bo" })).toMatchObject({ assignedTo: "p-bo" });
    expect(inserted()).toMatchObject({ asked_for_person_id: "p-bo" });
  });

  it("goes by the usual order while the person asked for is away, still keeping who it was", async () => {
    rota.on = onRota(["p-ann", "p-bo"]);
    rota.away = ["p-bo"];
    expect(await add({ askedFor: "p-bo" })).toMatchObject({ assignedTo: "p-ann" });
    expect(inserted()).toMatchObject({ asked_for_person_id: "p-bo" });
  });
});

describe("all or nothing", () => {
  const detailsFail = () => {
    resetFake();
    script("sales_opportunities", { error: { message: 'null value in column "next_step" violates not-null constraint' } });
    script("sales_subject_contacts", {}, {});
  };

  it("takes back the deal and the contacts it made when the details fail, in plain words", async () => {
    detailsFail();
    expect(await add()).toEqual({ ok: false, error: NOT_SAVED });
    expect(crm.removeNewDeal).toHaveBeenCalledWith("pipe", "deal-new");
    expect(contactsTakenBack().map((c) => c.filters)).toEqual([[["eq", "id", "link-a"]], [["eq", "id", "link-b"]]]);
    expect(console.error).toHaveBeenCalled();
  });

  it("takes back the contacts it made when the deal itself is not saved", async () => {
    crm.createDeal.mockResolvedValue({ ok: false, error: "insert on table deals violates foreign key constraint" });
    expect(await add()).toEqual({ ok: false, error: NOT_SAVED });
    expect(crm.removeNewDeal).not.toHaveBeenCalled();
    expect(contactsTakenBack()).toHaveLength(2);
  });

  it("leaves the contacts of a subject already on file alone", async () => {
    detailsFail();
    onFile();
    expect(await add()).toEqual({ ok: false, error: NOT_SAVED });
    expect(crm.removeNewDeal).toHaveBeenCalledWith("pipe", "deal-new");
    expect(contactsTakenBack()).toEqual([]);
  });

  it("still says it was not saved when the deal cannot be taken back, and logs which", async () => {
    detailsFail();
    crm.removeNewDeal.mockRejectedValue(new Error("connection reset"));
    expect(await add()).toEqual({ ok: false, error: NOT_SAVED });
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain("deal-new was not taken back");
  });
});

describe("someone with only a mobile", () => {
  const ELI = { name: "Eli Example", contact: "0491 570 158", role: "Owner" };

  it("is enough: they are the person the deal is with", async () => {
    await add({ contacts: [{ ...DEE, contact: "" }, ELI] });
    expect(people.addContacts).toHaveBeenCalledWith("sub-1", [{ ...DEE, contact: "" }, { ...ELI, asPerson: true }], 0);
  });

  it("stays a name and a mobile when someone else has an email", async () => {
    await add({ contacts: [ELI, DEE] });
    expect(people.addContacts).toHaveBeenCalledWith("sub-1", [ELI, DEE], 0);
  });

  it("is put on file when a known subject has nobody else", async () => {
    const mobileOnly = [contactRow({ person_id: null, contact: "0491 570 158" })];
    onFile(mobileOnly);
    people.withPersonOnFile.mockResolvedValue([{ ...mobileOnly[0], person_id: "p-eli" }]);
    expect(await add()).toMatchObject({ ok: true });
    expect(people.withPersonOnFile).toHaveBeenCalledWith(mobileOnly);
    expect(dealGiven()).toMatchObject({ person_id: "p-eli" });
  });

  it("is refused when a known subject has nobody to reach, writing nothing", async () => {
    onFile([contactRow({ person_id: null, contact: null })]);
    expect(await add()).toEqual({ ok: false, error: NO_ONE_TO_REACH });
    expect(people.withPersonOnFile).not.toHaveBeenCalled();
    expect(crm.createDeal).not.toHaveBeenCalled();
  });
});
