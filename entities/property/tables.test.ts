import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROPERTY_TABLES } from "./tables";

// The tables Property owns are declared twice: here, for code that wants the
// list, and in entities.manifest.json, which is what the ownership ratchet
// actually enforces. Two copies drift, so this pins them together.
describe("property tables", () => {
  it("declares exactly the tables entities.manifest.json gives property", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../entities.manifest.json", import.meta.url), "utf8")) as { entities: Record<string, { tables?: string[] }> };
    expect([...PROPERTY_TABLES].sort()).toEqual([...(manifest.entities["property"].tables ?? [])].sort());
  });
});
