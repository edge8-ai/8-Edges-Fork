import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { assistantToolFiles } from "@/scripts/assistant-tool-files.mjs";

// The assistants cannot read team members' signed contracts (T1.107): a contract
// states pay. The database closes the table to every assistant role; this proves
// the second lock, that both assistants refuse the name and that no tool a chat
// route can run names the table.
const ROOT = path.resolve(__dirname, "..", "..", "..");
const TABLE = "team_member_contracts_sensitive";
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const REFUSING = ["entities/assistant/lib/admin-chat/db.ts", "entities/assistant/lib/team-chat/db.ts"];

describe("the assistants have no read of team member contracts", () => {
  it("refuses the name in both assistants' SQL tools", () => {
    for (const file of REFUSING) expect(read(file)).toContain(TABLE);
  });

  it("names the table in no other file a chat route can run a tool through", () => {
    const files = assistantToolFiles(ROOT);
    expect(files.length).toBeGreaterThan(3);
    expect(files.filter((f) => !REFUSING.includes(f) && read(f).includes(TABLE))).toEqual([]);
  });
});
