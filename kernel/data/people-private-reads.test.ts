import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Some reads of people and team members hold what only one page may show: a
// person's whole row (notes, gender, consent and every contact detail), whom to
// call for somebody, a member's own profile, the record HR edits, and why
// people left. Any file may import the kernel, so this reads the source and
// fails when another one names them. A new page that needs one is a privacy
// decision: it is added here on purpose, not in passing.
const PEOPLE = "kernel/data/people.ts";
const MEMBERS = "kernel/data/team-members.ts";
const MEMBER_LISTS = "kernel/data/team-members-lists.ts";
const ONLY_FOR: [read: string, home: string, allowed: string][] = [
  ["peopleWholeRecords", PEOPLE, "entities/crm/lib/contacts.ts"],
  ["peopleEmergencyContacts", PEOPLE, "entities/org/routes/admin/(dashboard)/talent/team/[id]/page.tsx"],
  ["teamMemberOwnProfiles", MEMBERS, "entities/team/lib/data.ts"],
  ["teamMemberAdminRecords", MEMBERS, "entities/org/routes/admin/(dashboard)/talent/team/page.tsx"],
  ["listHiresWithEmailAndLeavingNotes", MEMBER_LISTS, "entities/onboarding/lib/outcomes.ts"],
];

const ROOT = path.resolve(__dirname, "../..");

const sources = ["entities", "kernel", "app"].flatMap((top) =>
  fs
    .readdirSync(path.join(ROOT, top), { recursive: true, encoding: "utf8" })
    .map((file) => path.join(top, file))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)),
);

const naming = (read: string) => sources.filter((file) => new RegExp(`\\b${read}\\b`).test(fs.readFileSync(path.join(ROOT, file), "utf8")));

it.each(ONLY_FOR)("%s is used by the page it is for and by nothing else", (read, home, allowed) => {
  expect(fs.readFileSync(path.join(ROOT, home), "utf8")).toContain(`export const ${read} `);
  expect(naming(read).filter((file) => file !== home && file !== allowed)).toEqual([]);
});

it("would see a file that names one", () => {
  expect(naming("peopleNames")).toContain("entities/training/lib/leavers.ts");
});
