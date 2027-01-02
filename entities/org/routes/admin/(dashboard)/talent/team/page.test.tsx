import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientPlacement } from "@/entities/contacts/client";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The Team page's Clients tab (T1.113), rendered the way a person would see it.
// The stand-ins are the database, the guard and the other entities' doors.
// Companies and people are invented.

vi.mock("@/kernel/data/supabase", async () => (await import("@/kernel/data/testing/fake-company-os")).fakeSupabase());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));
const guards: string[] = [];
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: async (atom: string) => void guards.push(atom) }));
const placements = vi.fn<() => Promise<ClientPlacement[]>>();
vi.mock("@/entities/contacts", () => ({ activePlacementsWithClients: () => placements() }));
vi.mock("@/entities/crm", () => ({ portalStatusesFor: async () => () => "none" }));
const coachingAsked = vi.fn(async () => ({ data: [], error: null }));
vi.mock("@/entities/coaching", () => ({ coachingProfilesOfMembers: () => coachingAsked(), heldOneOnOnesOfProfiles: async () => ({ data: [], error: null }) }));
vi.mock("@/entities/company-os/client", () => ({ COUNTRIES: [] }));
vi.mock("./actions", () => ({ updateTeamMember: vi.fn(), createAndAssignPosition: vi.fn() }));
const listed = vi.fn();
vi.mock("@/kernel/identity/lists", () => ({
  teamMemberIdsPage: async (...args: unknown[]) => (listed(...args), { rows: ["tm-1"], total: 1, page: 1, pageSize: 25, error: null }),
  countTeamMembers: async () => 5,
  isTeamOrder: (key: string | undefined) => key === "status",
}));

const { default: TeamPage } = await import("./page");

const member = (id: string, name: string) => ({
  id, employee_number: "E001", employment_type: "contract", status: "active", person_id: `p-${id}`, manager_id: null, work_location: null, position_id: "pos-1",
  people: { display_name: name, email: `${id}@example.com` },
});
const placed = (company_id: string, company_name: string, id: string, name: string): ClientPlacement => ({
  company_id, company_name, team_member_id: id, name, employee_number: "E001", role: "AI Officer", employment_type: "contract", start_date: "2026-03-01",
});

/** Render a tab. The reads of team_members (three for the pickers, then the records shown) all answer the same rows. */
async function render(searchParams: Record<string, string>, members = [member("tm-1", "Dana Pham"), member("tm-2", "Ben Okoro")]) {
  script("departments", { data: [] });
  // The titles on offer, then the titles of the people shown: theirs is no longer offered.
  script("positions", { data: [] }, { data: [{ id: "pos-1", title: "Engineer" }] });
  script("team_members", { data: members }, { data: members }, { data: members }, { data: members });
  return renderToStaticMarkup(await TeamPage({ searchParams: Promise.resolve(searchParams) }));
}

beforeEach(() => {
  resetFake();
  guards.length = 0;
  listed.mockClear();
  coachingAsked.mockClear();
  placements.mockReset();
  placements.mockResolvedValue([placed("c-1", "Acme", "tm-1", "Dana Pham"), placed("c-1", "Acme", "tm-2", "Ben Okoro"), placed("c-2", "Borealis", "tm-1", "Dana Pham")]);
});

describe("Team, Clients tab", () => {
  it("asks for org.people and lists each client with its people, the first folder open", async () => {
    const html = await render({ seg: "clients" });
    expect(guards).toEqual(["org.people"]);
    expect(html).toContain("Showing clients: 2 people placed with 2 clients.");
    expect(html).toMatch(/aria-selected="true"[^>]*>Clients \(2\)</);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html.match(/class="ats-folder" aria-expanded="(true|false)"/g)).toEqual([
      'class="ats-folder" aria-expanded="true"',
      'class="ats-folder" aria-expanded="false"',
    ]);
    expect(html).toContain("2 people</span>");
    expect(html).toContain("1 person</span>");
    // Every placed person's row opens the shelf.
    expect(html.match(/<tr class="is-clickable"/g)).toHaveLength(3);
  });

  it("gives each folder button the rows it names", async () => {
    const html = await render({ seg: "clients" });
    const controlled = [...html.matchAll(/aria-controls="(client-folder-[^"]+)"/g)].map((m) => m[1]);
    expect(controlled).toEqual(["client-folder-c-1", "client-folder-c-2"]);
    for (const id of controlled) expect(html).toContain(`<tbody id="${id}"`);
    expect(html).toContain('<tbody id="client-folder-c-2" hidden="">');
  });

  it("reads the placed people by id, each once, and neither the paged list nor the 1-1s", async () => {
    await render({ seg: "clients" });
    const byId = calls.filter((c) => c.table === "team_members").flatMap((c) => c.filters);
    expect(byId).toEqual([["in", "id", ["tm-1", "tm-2"]]]);
    expect(listed).not.toHaveBeenCalled();
    expect(coachingAsked).not.toHaveBeenCalled();
  });

  it("shows the person's own title where the placement names no role", async () => {
    placements.mockResolvedValue([{ ...placed("c-1", "Acme", "tm-1", "Dana Pham"), role: null }, placed("c-2", "Borealis", "tm-2", "Ben Okoro")]);
    const html = await render({ seg: "clients" });
    expect(html.match(/<td>(Engineer|AI Officer)<\/td>/g)).toEqual(["<td>Engineer</td>", "<td>AI Officer</td>"]);
  });

  it("says so when nobody is placed", async () => {
    placements.mockResolvedValue([]);
    const html = await render({ seg: "clients" });
    expect(html).toContain("Nobody is placed with a client yet.");
    expect(html).toContain("Showing clients: 0 people placed with 0 clients.");
  });

  it("raises when the placements cannot be read, rather than showing an empty tab", async () => {
    placements.mockRejectedValue(new Error("read failed"));
    await expect(render({ seg: "clients" })).rejects.toThrow("read failed");
  });

  it("raises when the placed people's records cannot be read, rather than listing rows that open nothing", async () => {
    script("departments", { data: [] });
    script("positions", { data: [] });
    // The three reads for the pickers are answered first, then the read by id.
    script("team_members", { data: [] }, { data: [] }, { data: [] }, { error: { message: "timeout" } });
    await expect(TeamPage({ searchParams: Promise.resolve({ seg: "clients" }) })).rejects.toThrow("[team members] admin records: timeout");
  });
});

describe("Team, the other tabs", () => {
  it("lists Current as before and offers the Clients tab without this tab's search or sort", async () => {
    const html = await render({ q: "dana", sort: "status", dir: "desc", page: "2" });
    expect(html).toContain("Showing current: 1 team member.");
    expect(html).toMatch(/aria-selected="true"[^>]*>Current \(5\)</);
    expect(html).toContain('href="/admin/talent/team?seg=clients"');
    expect(html).not.toContain("ats-folder");
    expect(listed.mock.calls[0][0]).toMatchObject({ page: 2, search: "dana", sort: "status", dir: "desc", statuses: ["active"], employment: "any" });
    expect(coachingAsked).toHaveBeenCalledTimes(1);
  });

  it("shows the error when the records of the page cannot be read", async () => {
    script("departments", { data: [] });
    script("positions", { data: [] });
    script("team_members", { data: [] }, { data: [] }, { data: [] }, { error: { message: "timeout" } });
    const html = renderToStaticMarkup(await TeamPage({ searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/admin-alert--err[^>]*>timeout</);
  });

  it("still lists the team when the placements cannot be read, and only the count is missing", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    placements.mockRejectedValue(new Error("read failed"));
    const html = await render({});
    expect(html).toContain("Dana Pham");
    expect(html).toMatch(/>Clients<\/a>/);
    expect(logged).toHaveBeenCalledWith("[talent/team] client count", expect.any(Error));
    logged.mockRestore();
  });
});
