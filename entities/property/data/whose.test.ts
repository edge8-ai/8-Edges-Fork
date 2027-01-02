import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (t: string) => builderFor(t) },
  companyOsUntyped: { from: (t: string) => builderFor(t) },
}));

import { ownList } from "./whose";

// Invented people only.
const member = (id: string, personId: string | null, email: string | null = null) => ({ id, name: `Name of ${id}`, groups: [], person_id: personId, email });
const theirs = (memberId: string) => ({ status: "ok", owner: { memberId, name: `Name of ${memberId}` } });

beforeEach(() => resetFake());

describe("ownList", () => {
  it("is the list of the login linked to them", async () => {
    script("property_members", { data: [member("m-1", "p-1"), member("m-2", "p-2")] });
    script("property_member_links", { data: [] });
    expect(await ownList("p-2")).toEqual(theirs("m-2"));
    expect(calls.some((c) => c.table === "people")).toBe(false);
  });

  it("finds a login no sync has linked yet by its email, whatever its case", async () => {
    script("property_members", { data: [member("m-1", null, "Mika@Example.test ")] });
    script("people", { data: [{ id: "p-1", email: "mika@example.test" }] });
    script("property_member_links", { data: [] });
    expect(await ownList("p-1")).toEqual(theirs("m-1"));
  });

  it("never takes a login that is somebody else's for having the same email", async () => {
    script("property_members", { data: [member("m-1", "p-9", "office@example.test")] });
    script("people", { data: [{ id: "p-1", email: "office@example.test" }] });
    expect(await ownList("p-1")).toEqual({ status: "none" });
  });

  it("raises when their address cannot be read, rather than saying they have no list", async () => {
    script("property_members", { data: [member("m-1", null, "mika@example.test")] });
    script("people", { error: { message: "timeout" } });
    await expect(ownList("p-1")).rejects.toThrow("timeout");
  });

  it("does not choose between two logins that could both be theirs", async () => {
    script("property_members", { data: [member("m-1", null, "mika@example.test"), member("m-2", null, "mika@example.test")] });
    script("people", { data: [{ id: "p-1", email: "mika@example.test" }] });
    expect(await ownList("p-1")).toEqual({ status: "ambiguous" });
  });

  it("shows the list of the login theirs counts as", async () => {
    script("property_members", { data: [member("m-1", "p-1"), member("m-3", null)] });
    script("property_member_links", { data: [{ kind: "alias", alias_of: "m-3" }] });
    expect(await ownList("p-1")).toEqual(theirs("m-3"));
  });

  it("has no list for a shared account, for one counted as a login that has gone, or for nobody", async () => {
    script("property_members", { data: [member("m-1", "p-1")] }, { data: [member("m-1", "p-1")] });
    script("property_member_links", { data: [{ kind: "shared", alias_of: null }] }, { data: [{ kind: "alias", alias_of: "m-gone" }] });
    expect(await ownList("p-1")).toEqual({ status: "shared" });
    expect(await ownList("p-1")).toEqual({ status: "absent" });
    expect(await ownList(null)).toEqual({ status: "none" });
  });

  it("raises when the logins cannot be read, rather than saying they have no list", async () => {
    script("property_members", { error: { message: "timeout" } });
    await expect(ownList("p-1")).rejects.toThrow("timeout");
  });
});
