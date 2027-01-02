import { beforeEach, describe, expect, it, vi } from "vitest";
import { placeholderEmail } from "@/kernel/config/placeholder-email";
import { answerOnlySelectedColumns, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { contactRow, opportunity } from "./__fixtures__/records";

// Who an opportunity is with. Someone on file already is linked, never made
// again, and a save that is refused takes back the companies it made.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const getOrCreatePerson = vi.hoisted(() => vi.fn());
vi.mock("@/kernel/data/company-os", () => ({ getOrCreatePerson }));
const read = vi.hoisted(() => vi.fn());
vi.mock("./opportunities", () => ({ readOpportunity: read, OPPORTUNITY_NOT_FOUND: "That opportunity was not found." }));

const { addContacts, addContactTo, contactsMatching, pickedPeople, withPersonOnFile } = await import("./contacts");

const DUPLICATE = { error: { message: "duplicate key", code: "23505" } as { message: string } };
const insertedLinks = () => (calls.find((c) => c.table === "sales_subject_contacts" && c.ops.includes("insert"))?.payloads[0] ?? []) as Record<string, unknown>[];
const companyWrites = (verb: "insert" | "delete") => calls.filter((c) => c.table === "companies" && c.ops.includes(verb));

beforeEach(() => {
  resetFake();
  getOrCreatePerson.mockReset().mockResolvedValue({ ok: true, id: "p-new" });
  read.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("contactsMatching", () => {
  const DEE = { id: "p-dee", full_name: "Dee Example", display_name: null, preferred_name: null, email: "dee@example.test", phone: null };
  beforeEach(() => answerOnlySelectedColumns());

  it("asks that every word typed is in the name, email or phone, and leaves out anyone archived", async () => {
    script("people", { data: [DEE] });
    expect(await contactsMatching("dee  0491")).toEqual([{ personId: "p-dee", name: "Dee Example", email: "dee@example.test", phone: null }]);
    expect(calls[0].filters.filter(([op]) => op === "or")).toHaveLength(2);
    expect(calls[0].filters).toContainEqual(["is", "archived_at", null]);
  });

  it("carries their phone, and shows no address for one with only a placeholder", async () => {
    script("people", { data: [{ ...DEE, email: placeholderEmail(), phone: "0491 570 156" }] });
    expect((await contactsMatching("0491"))[0]).toMatchObject({ email: null, phone: "0491 570 156" });
  });

  it.each(["", " d ", "%*", "%d"])("asks nothing for %j, too little to go on", async (typed) => {
    expect(await contactsMatching(typed)).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("answers the picked ones still on file, by the name on record", async () => {
    script("people", { data: [DEE] });
    expect([...(await pickedPeople(["p-dee", "p-gone"]))]).toEqual([["p-dee", "Dee Example"]]);
    expect(await pickedPeople([])).toEqual(new Map());
  });
});

describe("a company", () => {
  const COMPANY = { name: "Example Holdings Ltd", contact: "", role: "Owner" };

  it("already on file by its name is linked, in any case, and no second one made", async () => {
    script("companies", { data: [{ id: "co-1", name: "example holdings ltd" }] });
    script("sales_subject_contacts", { data: [contactRow({ person_id: null, company_id: "co-1" })] });
    await addContacts("sub-1", [COMPANY], 2);
    expect(insertedLinks()).toEqual([{ subject_id: "sub-1", person_id: null, company_id: "co-1", name: "Example Holdings Ltd", contact: null, role: "Owner", position: 2 }]);
    expect(companyWrites("insert")).toEqual([]);
  });

  it("is made when none of that name is on file", async () => {
    script("companies", { data: [{ id: "co-other", name: "Example Holdings Ltd (North)" }] }, { data: { id: "co-new" } });
    script("sales_subject_contacts", { data: [] });
    await addContacts("sub-1", [COMPANY], 0);
    expect(companyWrites("insert")[0].payloads[0]).toEqual({ name: "Example Holdings Ltd" });
    expect(insertedLinks()[0]).toMatchObject({ company_id: "co-new" });
  });

  it("made for a save that is refused is taken back; one on file never is", async () => {
    script("companies", { data: [] }, { data: { id: "co-new" } }, {});
    script("sales_subject_contacts", DUPLICATE);
    expect(await addContacts("sub-1", [COMPANY], 0)).toBeNull();
    expect(companyWrites("delete")[0].filters).toEqual([["eq", "id", "co-new"]]);
    resetFake();
    script("companies", { data: [{ id: "co-1", name: "Example Holdings Ltd" }] });
    script("sales_subject_contacts", DUPLICATE);
    expect(await addContacts("sub-1", [COMPANY], 0)).toBeNull();
    expect(companyWrites("delete")).toEqual([]);
  });

  it("made before a later contact fails is taken back too", async () => {
    script("companies", { data: [] }, { data: { id: "co-new" } }, {});
    getOrCreatePerson.mockResolvedValue({ ok: false, error: "timeout" });
    await expect(addContacts("sub-1", [COMPANY, { name: "Dee Example", contact: "dee@example.test", role: "" }], 0)).rejects.toThrow("timeout");
    expect(companyWrites("delete")).toHaveLength(1);
  });
});

describe("a person", () => {
  it("with an email is made or found by it, a mobile typed beside it kept", async () => {
    script("sales_subject_contacts", { data: [] });
    await addContacts("sub-1", [{ name: " Dee Example ", contact: "dee@example.test", role: "", mobile: " 0491 570 159 " }], 1);
    expect(getOrCreatePerson).toHaveBeenCalledWith({ email: "dee@example.test", name: "Dee Example", phone: "0491 570 159", source: "sales" });
    expect(insertedLinks()[0]).toMatchObject({ person_id: "p-new", contact: "0491 570 159", position: 1 });
  });

  it("picked from those on file is linked as they are", async () => {
    script("sales_subject_contacts", { data: [] });
    await addContacts("sub-1", [{ name: "Example Holdings Ltd", contact: "", role: "", personId: "p-dee" }], 0);
    expect(insertedLinks()[0]).toMatchObject({ person_id: "p-dee", company_id: null });
    expect(getOrCreatePerson).not.toHaveBeenCalled();
  });
});

describe("someone with only a mobile", () => {
  const ELI = { name: "Eli Example", contact: "0491 570 158", role: "" };
  const add = () => addContacts("sub-1", [{ ...ELI, asPerson: true }], 0);

  it("goes on file with a placeholder address when the deal is with them", async () => {
    script("people", { data: [{ id: "p-other", full_name: "Someone Else", email: "else@example.test" }] });
    script("sales_subject_contacts", { data: [] }, { data: [] });
    await add();
    expect(getOrCreatePerson).toHaveBeenCalledWith({ email: expect.stringMatching(/^no-email\+[0-9a-f-]{36}@edge8\.local$/), name: "Eli Example", phone: "0491 570 158", source: "sales" });
    expect(insertedLinks()[0]).toMatchObject({ person_id: "p-new", contact: "0491 570 158" });
  });

  it("is linked when they are on file by that name and mobile, one with a real email first", async () => {
    script("people", {
      data: [
        { id: "p-old", full_name: "eli example", email: placeholderEmail() },
        { id: "p-eli", full_name: "Eli Example", email: "eli@example.test" },
      ],
    });
    script("sales_subject_contacts", { data: [] }, { data: [] });
    await add();
    expect(getOrCreatePerson).not.toHaveBeenCalled();
    expect(insertedLinks()[0]).toMatchObject({ person_id: "p-eli" });
  });

  it("is found through another subject they are a contact of", async () => {
    script("people", { data: [] }, { data: [{ id: "p-known", full_name: "Eli E", email: "eli@example.test" }] });
    script("sales_subject_contacts", { data: [{ person_id: "p-known", name: "Eli Example" }, { person_id: "p-other", name: "Someone Else" }, { person_id: null, name: "Eli Example" }] }, { data: [] });
    await add();
    expect(calls.filter((c) => c.table === "people")[1].filters).toContainEqual(["in", "id", ["p-known"]]);
    expect(insertedLinks()[0]).toMatchObject({ person_id: "p-known" });
  });

  it("puts nobody on file when the people with that mobile cannot be read", async () => {
    script("people", { error: { message: "connection reset" } });
    script("sales_subject_contacts", { data: [] });
    await expect(add()).rejects.toThrow();
    expect(getOrCreatePerson).not.toHaveBeenCalled();
  });

  it("stays a name and a mobile when the deal is with someone else", async () => {
    script("sales_subject_contacts", { data: [] });
    await addContacts("sub-1", [ELI], 0);
    expect(getOrCreatePerson).not.toHaveBeenCalled();
    expect(insertedLinks()[0]).toMatchObject({ person_id: null, contact: "0491 570 158" });
  });
});

describe("withPersonOnFile", () => {
  const mobile = (id: string, contact: string | null) => contactRow({ id, person_id: null, contact });

  it("leaves contacts with a person or a company among them as they are", async () => {
    const contacts = [mobile("a", "0491 570 158"), contactRow({ id: "b" })];
    expect(await withPersonOnFile(contacts)).toEqual(contacts);
    expect(calls).toEqual([]);
  });

  it("puts the first one with a mobile on file, and only while they still have nobody", async () => {
    script("people", { data: [] });
    script("sales_subject_contacts", { data: [] }, {});
    const contacts = [mobile("a", null), mobile("b", "0491 570 158"), mobile("c", "0491 570 159")];
    expect((await withPersonOnFile(contacts)).map((c) => c.person_id)).toEqual([null, "p-new", null]);
    const update = calls.find((c) => c.ops.includes("update"));
    expect(update?.payloads[0]).toEqual({ person_id: "p-new" });
    expect(update?.filters).toEqual([["eq", "id", "b"], ["is", "person_id", null]]);
  });

  it("changes nothing when none has a mobile", async () => {
    expect(await withPersonOnFile([mobile("a", null)])).toEqual([mobile("a", null)]);
    expect(getOrCreatePerson).not.toHaveBeenCalled();
  });
});

describe("one more contact on an opportunity", () => {
  const DEE = { name: "Dee Example", contact: "dee@example.test", role: "" };
  const add = (input: Parameters<typeof addContactTo>[1] = DEE) => addContactTo("deal-1", input);

  it("goes after the ones there are", async () => {
    read.mockResolvedValue(opportunity());
    script("sales_subject_contacts", { data: [contactRow({ position: 3 })] }, { data: [] });
    expect(await add()).toEqual({ ok: true });
    expect(insertedLinks()[0]).toMatchObject({ subject_id: "sub-1", position: 4 });
  });

  it("is refused when they are on it already, cannot be reached, or are no longer on file", async () => {
    read.mockResolvedValue(opportunity());
    script("sales_subject_contacts", { data: [] }, DUPLICATE);
    expect(await add()).toEqual({ ok: false, error: "Dee Example is already on it." });
    expect(await add({ ...DEE, contact: "" })).toEqual({ ok: false, error: "Add their name, and a mobile or an email." });
    script("people", { data: [] });
    expect(await add({ ...DEE, personId: "p-gone" })).toEqual({ ok: false, error: "They are no longer on file. Pick again." });
    read.mockResolvedValue(null);
    expect(await add()).toEqual({ ok: false, error: "That opportunity was not found." });
  });
});
