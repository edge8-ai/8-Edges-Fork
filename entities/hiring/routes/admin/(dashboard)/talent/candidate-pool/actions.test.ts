import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// T1.105. Add candidate on the candidate pool: a scouted person needs only a
// name and an email; the CV and the About note are optional. The tables are
// the house fake, and the hiring writers are spies, so each case pins what was
// written and which screen ran.
const h = vi.hoisted(() => ({
  asked: [] as string[],
  uploads: [] as string[],
  scoutingFor: [] as (string | null)[],
  application: vi.fn(),
  resume: vi.fn(),
  familyScreen: vi.fn(),
  audit: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
  supabase: {
    from: (table: string) => builderFor(table),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          h.uploads.push(path);
          return { error: null };
        },
      }),
    },
  },
}));
vi.mock("@/kernel/identity/access-request", () => ({
  requirePermission: async (p: string) => {
    h.asked.push(p);
    return { user: { email: "admin@example.test" } };
  },
}));
// The screen runs at once here, so a case can see which one was asked for.
vi.mock("@/kernel/audit/background", () => ({
  runInBackground: (_id: string, _subject: string, job: () => Promise<unknown>) => void job(),
}));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: h.audit }));
vi.mock("@/kernel/data/company-os", () => ({ getOrCreatePerson: async () => ({ ok: true, id: "person-1" }) }));
vi.mock("@/kernel/identity/writes", () => ({
  updatePeople: (row: unknown) => builderFor("people").update(row),
  insertDocuments: (row: unknown) => builderFor("documents").insert(row),
}));
vi.mock("@/entities/hiring/lib/applications", () => ({
  getOrCreateApplication: h.application,
  attachApplicationResume: h.resume,
}));
vi.mock("@/entities/hiring/lib/family-screen", () => ({ screenApplicationForFamily: h.familyScreen }));
vi.mock("@/entities/hiring/lib/scouting", () => ({
  scoutingRequisitionId: async (family: string | null) => {
    h.scoutingFor.push(family);
    return { ok: true, id: `scouting-${family ?? "none"}` };
  },
}));

import { addScoutedCandidate } from "./actions";

function form(fields: Record<string, string>, cv?: File): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (cv) fd.append("resume", cv);
  return fd;
}

const cv = () => new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });

// The writes intakeCandidate makes before the application, in order.
function scriptIntake(opts: { existing?: boolean; title?: string } = {}) {
  script("job_requisitions", { data: { id: "req", title: opts.title ?? "Scouted: Designer" } });
  script("applications", { data: opts.existing ? { id: "app-old" } : null });
  script("people", { data: null });
}

beforeEach(() => {
  resetFake();
  h.asked.length = 0;
  h.uploads.length = 0;
  h.scoutingFor.length = 0;
  for (const spy of [h.application, h.resume, h.familyScreen, h.audit, h.revalidate]) spy.mockReset();
  h.application.mockResolvedValue({ ok: true, id: "app-1" });
  h.resume.mockResolvedValue({ ok: true, documentId: "doc-1" });
  h.familyScreen.mockResolvedValue({ ok: true, rating: 4 });
});

describe("addScoutedCandidate", () => {
  it("asks for hiring.ats and refuses a bad email before touching anything", async () => {
    const res = await addScoutedCandidate(form({ fullName: "Ana", email: "not-an-email" }, cv()));
    expect(res).toEqual({ ok: false, error: "A valid email is required." });
    expect(h.asked).toEqual(["hiring.ats"]);
    expect(h.scoutingFor).toHaveLength(0);
    expect(h.uploads).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it("refuses a LinkedIn that is not a link and a role family it does not know", async () => {
    expect(await addScoutedCandidate(form({ fullName: "Ana", email: "ana@example.test", linkedinUrl: "javascript:x" }))).toMatchObject({ ok: false });
    expect(await addScoutedCandidate(form({ fullName: "Ana", email: "ana@example.test", roleFamily: "astronaut" }))).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it("adds a candidate with only a name and an email, under the no-role scouting requisition", async () => {
    scriptIntake({ title: "Scouted: no role yet" });
    const res = await addScoutedCandidate(form({ fullName: " Ana Tran ", email: "Ana@Example.test", roleFamily: "" }));
    expect(res).toEqual({ ok: true, applicationId: "app-1" });
    expect(h.scoutingFor).toEqual([null]);
    expect(h.application).toHaveBeenCalledWith("person-1", "scouting-none", expect.objectContaining({ coverLetter: null, source: "sourced", sourceDetail: "admin_candidate_pool" }));
    expect(h.resume).not.toHaveBeenCalled();
    expect(h.familyScreen).not.toHaveBeenCalled();
    expect(h.revalidate).toHaveBeenCalledWith("/admin/talent/candidate-pool");
  });

  it("keeps About where an applicant's cover letter goes, and the title on the profile", async () => {
    scriptIntake();
    script("candidate_profile", { data: null });
    await addScoutedCandidate(form({ fullName: "Ana", email: "ana@example.test", roleFamily: "designer", currentTitle: "Lead designer", about: "Met at a meetup." }));
    expect(h.application).toHaveBeenCalledWith("person-1", "scouting-designer", expect.objectContaining({ coverLetter: "Met at a meetup." }));
    const profile = calls.find((c) => c.table === "candidate_profile");
    expect(profile?.payloads[0]).toMatchObject({ person_id: "person-1", current_title: "Lead designer" });
  });

  it("with a CV and a role family, rates the CV against that family and never starts the hiring chain", async () => {
    scriptIntake();
    await addScoutedCandidate(form({ fullName: "Ana", email: "ana@example.test", roleFamily: "designer" }, cv()));
    expect(h.uploads).toHaveLength(1);
    expect(h.resume).toHaveBeenCalledWith("app-1", expect.objectContaining({ storagePath: h.uploads[0] }));
    expect(h.familyScreen).toHaveBeenCalledWith("app-1", "designer");
    // The chain drafts invites and declines for a live job; a scouted candidate
    // has none, so no application row is ever given a chain step.
    expect(calls.filter((c) => c.table === "applications" && c.ops.includes("update"))).toHaveLength(0);
  });

  it("with a CV but no role family, stores the CV and runs no screen", async () => {
    scriptIntake({ title: "Scouted: no role yet" });
    await addScoutedCandidate(form({ fullName: "Ana", email: "ana@example.test" }, cv()));
    expect(h.resume).toHaveBeenCalled();
    expect(h.familyScreen).not.toHaveBeenCalled();
  });

  it("names a duplicate in the pool's own words", async () => {
    scriptIntake({ existing: true });
    const res = await addScoutedCandidate(form({ fullName: "Ana", email: "ana@example.test", roleFamily: "designer" }));
    expect(res).toEqual({ ok: false, error: "Ana is already in the pool under this role family." });
    expect(h.application).not.toHaveBeenCalled();
  });
});
