import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePortalPermission: async () => ({ personId: "p1" }) }));
vi.mock("@/entities/portal/lib/profile", () => ({ updatePersonalProfile: vi.fn() }));

import { revalidatePath } from "next/cache";
import { updatePersonalProfile, type PersonalProfile } from "@/entities/portal/lib/profile";
import { savePersonalProfile } from "./actions";

const refreshed = () => vi.mocked(revalidatePath).mock.calls.map(([path]) => path);
beforeEach(() => vi.clearAllMocks());

describe("savePersonalProfile", () => {
  it("refreshes the pages when the details were saved and the job title was not", async () => {
    vi.mocked(updatePersonalProfile).mockResolvedValue({ ok: false, error: "not your job title", partlySaved: true });
    expect(await savePersonalProfile({} as PersonalProfile)).toEqual({ ok: false, error: "not your job title" });
    expect(refreshed()).toEqual(["/portal/profile", "/portal"]);
  });

  it("refreshes nothing when nothing was saved", async () => {
    vi.mocked(updatePersonalProfile).mockResolvedValue({ ok: false, error: "Could not save your details." });
    expect(await savePersonalProfile({} as PersonalProfile)).toMatchObject({ ok: false });
    expect(refreshed()).toEqual([]);
  });
});
