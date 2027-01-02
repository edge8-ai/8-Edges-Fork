import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { ReadFailure } from "@/kernel/data/read";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { personIdForAuthUser } = await import("./access-rows");

beforeEach(() => resetFake());

describe("personIdForAuthUser", () => {
  it("names the person behind a sign-in, an archived one included", async () => {
    script("people", { data: [{ id: "p1" }] });
    expect(await personIdForAuthUser("auth-1")).toBe("p1");
    expect(calls[0].filters).toEqual([["eq", "auth_user_id", "auth-1"]]);
  });

  it("is null for a sign-in nobody holds, and raises a failed read rather than saying so", async () => {
    script("people", { data: [] });
    expect(await personIdForAuthUser("auth-1")).toBeNull();
    script("people", { error: { message: "db down" } });
    await expect(personIdForAuthUser("auth-1")).rejects.toBeInstanceOf(ReadFailure);
  });
});
