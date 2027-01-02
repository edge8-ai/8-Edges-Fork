import { beforeEach, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";

// A person opens their own contract and no other (T1.110), through the real
// org door on the kernel's fake: whose contract it is comes from the sign-in.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const ME = "11111111-1111-4111-8111-111111111111";
const PERSON = "22222222-2222-4222-8222-222222222222";
const CONTRACT = "33333333-3333-4333-8333-333333333333";
const requirePermission = vi.fn(async (_atom: string) => ({}));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: (atom: string) => requirePermission(atom) }));
vi.mock("@/kernel/identity/team-auth", () => ({ requireTeamMember: async () => ({ personId: PERSON }) }));

const { GET } = await import("./route");
const open = (contractId: string) => GET(new Request("https://os.example/team/profile/contract/x/"), { params: Promise.resolve({ contractId }) });

beforeEach(() => {
  resetFake();
  requirePermission.mockClear();
  script("team_members", { data: [{ id: ME, person_id: PERSON }] });
});

it("redirects to a signed link for the reader's own contract", async () => {
  script("team_member_contracts_sensitive", { data: { storage_path: `member/${ME}/a.pdf` } });
  scriptStorage("createSignedUrl", { data: { signedUrl: "https://files.example/signed" } });
  const res = await open(CONTRACT);
  expect(res.headers.get("location")).toBe("https://files.example/signed");
  expect(requirePermission).toHaveBeenCalledWith("surface.team");
  expect(calls[0].filters).toContainEqual(["in", "person_id", [PERSON]]);
  expect(calls[1].filters).toContainEqual(["eq", "team_member_id", ME]);
});

it("is a 404 for another person's contract, with nothing signed", async () => {
  script("team_member_contracts_sensitive", { data: null });
  expect((await open(CONTRACT)).status).toBe(404);
  expect(storageCalls).toHaveLength(0);
});

it("never calls a contract missing when it could not be read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  script("team_member_contracts_sensitive", { error: { message: "down" } });
  expect((await open(CONTRACT)).status).toBe(503);
});
