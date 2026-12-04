import { beforeEach, describe, expect, it, vi } from "vitest";

// The Invitations tab's count (I2.299.5, spec story 39): pending invitations
// plus the joiners waiting under Joined by link. Who is pending and who is
// waiting are tested where they are read (access-invite.test.ts,
// join-settle.test.ts); here the tab only puts them side by side.
const waiting = vi.hoisted(() => ({ invitations: [] as unknown[], joiners: [] as unknown[] }));
vi.mock("@/entities/company-os/lib/access-invite-pending", () => ({ loadInvitations: async () => waiting.invitations }));
vi.mock("@/entities/company-os/lib/join-settle", () => ({ loadUnsettledJoiners: async () => waiting.joiners }));

import { loadInvitationsTab } from "./invitations-tab";

beforeEach(() => {
  waiting.invitations = [];
  waiting.joiners = [];
});

describe("the Invitations tab", () => {
  it("counts pending invitations plus unsettled joiners, and lists both", async () => {
    waiting.invitations = [{ authUserId: "u-ana" }];
    waiting.joiners = [{ id: "j-1" }, { id: "j-2" }];
    const tab = await loadInvitationsTab();
    expect(tab.count).toBe(3);
    expect(tab.invitations).toEqual([{ authUserId: "u-ana" }]);
    expect(tab.joiners).toEqual([{ id: "j-1" }, { id: "j-2" }]);
  });

  it("counts the invitations alone when nobody is waiting", async () => {
    waiting.invitations = [{ authUserId: "u-ana" }, { authUserId: "u-bo" }];
    expect((await loadInvitationsTab()).count).toBe(2);
  });

  it("counts the joiners alone when no invitation is pending", async () => {
    waiting.joiners = [{ id: "j-1" }];
    expect((await loadInvitationsTab()).count).toBe(1);
  });
});
