import { describe, expect, it } from "vitest";
import { linkMembers, type MemberIO } from "./member-links";

const later = () => Date.now() + 60_000;

type Person = { id: string; email: string | null };
type Member = { id: string; email: string | null };

/** The team, the members still unlinked and the people already taken, with every link written to the log. */
function memoryIO(members: Member[], team: Person[], taken: string[] = [], over: Partial<MemberIO> = {}) {
  const log: string[] = [];
  const io: MemberIO = {
    unlinked: async () => members,
    team: async () => team,
    linkedPeople: async () => new Set(taken),
    link: async (m, p) => (log.push(`link:${m}:${p}`), true),
    ...over,
  };
  return { io, log };
}

const TEAM: Person[] = [
  { id: "p-mika", email: "mika@example.com" },
  { id: "p-noor", email: "Noor@example.com" },
];

describe("linking the system's people to ours", () => {
  it("links a member to the one team member with the same email, ignoring case and spaces", async () => {
    const { io, log } = memoryIO(
      [{ id: "m-1", email: "mika@example.com" }, { id: "m-2", email: " noor@example.com " }],
      TEAM,
    );
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 2, linked: 2, unmatched: 0, ambiguous: 0, failures: [] });
    expect(log).toEqual(["link:m-1:p-mika", "link:m-2:p-noor"]);
  });

  it("never makes a person: a member nobody owns the email of stays unlinked, and is counted", async () => {
    const { io, log } = memoryIO(
      [{ id: "m-1", email: "mika@example.com" }, { id: "m-9", email: "new.starter@example.com" }, { id: "m-10", email: null }, { id: "m-11", email: "not-an-email" }],
      TEAM,
    );
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 1, linked: 1, unmatched: 3, ambiguous: 0, failures: [] });
    expect(log).toEqual(["link:m-1:p-mika"]);
  });

  it("leaves two members that share an email alone, since a shared mailbox could be anyone's", async () => {
    const { io, log } = memoryIO(
      [{ id: "m-1", email: "mika@example.com" }, { id: "m-2", email: "MIKA@example.com" }, { id: "m-3", email: "noor@example.com" }],
      TEAM,
    );
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 1, linked: 1, unmatched: 0, ambiguous: 2, failures: [] });
    expect(log).toEqual(["link:m-3:p-noor"]);
  });

  it("leaves a person alone when another member already points at them", async () => {
    const { io, log } = memoryIO([{ id: "m-2", email: "mika@example.com" }], TEAM, ["p-mika"]);
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 0, linked: 0, unmatched: 0, ambiguous: 1, failures: [] });
    expect(log).toEqual([]);
  });

  it("leaves two team members that share an email alone", async () => {
    const twins: Person[] = [{ id: "p-1", email: "shared@example.com" }, { id: "p-2", email: "SHARED@example.com" }];
    const { io, log } = memoryIO([{ id: "m-1", email: "shared@example.com" }], twins);
    expect((await linkMembers({ deadline: later(), dryRun: false }, io)).ambiguous).toBe(1);
    expect(log).toEqual([]);
  });

  it("on a dry run says what it would link and writes nothing", async () => {
    const { io, log } = memoryIO([{ id: "m-1", email: "mika@example.com" }], TEAM);
    expect(await linkMembers({ deadline: later(), dryRun: true }, io)).toEqual({ matched: 1, linked: 0, unmatched: 0, ambiguous: 0, failures: [] });
    expect(log).toEqual([]);
  });

  it("does not count a member someone else linked in the meantime", async () => {
    const { io } = memoryIO([{ id: "m-1", email: "mika@example.com" }], TEAM, [], { link: async () => false });
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 1, linked: 0, unmatched: 0, ambiguous: 0, failures: [] });
  });

  it("names a member that failed and carries on with the next", async () => {
    const { io, log } = memoryIO(
      [{ id: "m-1", email: "mika@example.com" }, { id: "m-2", email: "noor@example.com" }],
      TEAM,
      [],
      {
        link: async (m, p) => {
          if (m === "m-1") throw new Error("a member's person: timeout");
          log.push(`link:${m}:${p}`);
          return true;
        },
      },
    );
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 2, linked: 1, unmatched: 0, ambiguous: 0, failures: ["m-1: a member's person: timeout"] });
    expect(log).toEqual(["link:m-2:p-noor"]);
  });

  it("reports a read it could not make, rather than nothing to link", async () => {
    const { io } = memoryIO([], TEAM, [], { team: async () => { throw new Error("read failed: people: timeout"); } });
    expect(await linkMembers({ deadline: later(), dryRun: false }, io)).toEqual({ matched: 0, linked: 0, unmatched: 0, ambiguous: 0, failures: ["members: read failed: people: timeout"] });
  });

  it("stops at the run's deadline and leaves the rest for the next run", async () => {
    const { io, log } = memoryIO([{ id: "m-1", email: "mika@example.com" }, { id: "m-2", email: "noor@example.com" }], TEAM);
    expect(await linkMembers({ deadline: Date.now() - 1, dryRun: false }, io)).toEqual({ matched: 2, linked: 0, unmatched: 0, ambiguous: 0, failures: [] });
    expect(log).toEqual([]);
  });
});
