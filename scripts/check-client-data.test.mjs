// Exercises scripts/check-client-data.mjs against throwaway fixture trees. Each
// rule is shown failing on a planted value (ADR 0033) and passing on an invented
// one. The planted values are assembled from pieces, so this file does not
// itself hold anything shaped like a person's details.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CONFIG_FILE, capitalisedWords, checkClientData, codesPattern, mask, namesPattern, scanText } from "./check-client-data.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "check-client-data.mjs");
const tmpDirs = [];

function fixture(files, config = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "client-data-"));
  tmpDirs.push(root);
  const all = { [CONFIG_FILE]: JSON.stringify({ modules: ["entities/ported"], names: ["Acme Homes"], allow: [], ...config }), ...files };
  for (const [rel, source] of Object.entries(all)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, source);
  }
  return root;
}
function run(root, ...args) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  return spawnSync("node", [SCRIPT, "--root", root, ...args], { encoding: "utf8", env });
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const rulesIn = (text) => scanText(text).map((f) => f.rule);

describe("what looks like a client's data is refused", () => {
  const planted = {
    email: ["jo", "realcompany.com.au"].join("@"),
    phone: ["0412", "345", "678"].join(" "),
    uuid: ["3e9a1c57", "b2d4", "4f68", "9a01", "c7e5d3b1f290"].join("-"),
    "street address": ["12", "Banksia", "Street"].join(" "),
    link: `https://${["portal", "realcompany", "com"].join(".")}/a`,
    "business or bank number": ["ABN", "12 345 678 901"].join(" "),
    "recording or chat id": `obs${"g4u5udj5j5617pd4"}`,
    "sum of money": ["$", "1,250"].join(""),
  };
  for (const [rule, value] of Object.entries(planted)) {
    it(`fails on a planted ${rule}`, () => {
      expect(rulesIn(`const x = "${value}";`)).toContain(rule);
    });
  }

  it("sees every way a phone number is written", () => {
    for (const p of [["+61", "412", "345", "678"].join(" "), ["(08)", "9345", "6789"].join(" "), ["04123", "45678"].join("")]) {
      expect(rulesIn(`call ${p} today`)).toContain("phone");
    }
  });

  it("reads comments, where names and quoted calls hide", () => {
    expect(rulesIn(`// ask at ${planted.email}\n/* ${planted["street address"]} */`)).toEqual(["email", "street address"]);
  });
});

describe("what is plainly invented passes", () => {
  it("accepts reserved domains, fiction numbers, repeated-digit ids and Example streets", () => {
    const text = [
      "jo@example.com", "ops@agency.test", "0491 570 156", "(08) 5550 1234",
      "11111111-1111-4111-8111-111111111111", "12 Example Street", "https://agency.example/a", "http://localhost:3000/x",
    ].join("\n");
    expect(scanText(text)).toEqual([]);
  });

  it("does not mistake dates, versions, timestamps or template holes for details", () => {
    expect(scanText("2026-12-22 20261222103000 v3.7.0 `${total}` s.replace(/a/, \"$1\") 1_700_000_000_000")).toEqual([]);
  });
});

describe("client names", () => {
  const names = namesPattern(["Acme Homes"]);
  it("matches however code spells the name", () => {
    for (const s of ["Acme Homes", "acmeHomes", "acme_homes_lot", "ACME-HOMES", "AcmeHomesLink", "fromAcmeHomes", "HTTPAcmeHomes", "_acmeHomes"]) {
      expect(scanText(s, { names }).map((f) => f.rule), s).toEqual(["client name"]);
    }
  });
  it("leaves a word that only contains the letters", () => {
    expect(scanText("pacme homestead", { names })).toEqual([]);
  });
  it("has no pattern for an empty list", () => {
    expect(namesPattern(["", " "])).toBeNull();
  });
});

describe("client card codes", () => {
  it("matches a code and its subtask by the listed prefixes only", () => {
    const codes = codesPattern(["AH"]);
    expect(scanText("// AH.122.3 moved it, as AH-7 did", { codes }).map((f) => f.value)).toEqual(["AH.122.3", "AH-7"]);
    expect(scanText("ADR 0033, I2.316, AHA.1", { codes })).toEqual([]);
    expect(codesPattern([])).toBeNull();
  });
});

describe("the tree", () => {
  it("passes a clean module and counts its files", () => {
    const root = fixture({ "entities/ported/a.ts": "export const a = 1;\n" });
    expect(checkClientData(root)).toEqual({ problems: [], files: 1 });
  });

  it("reads tests, seeds and data files, not only code", () => {
    const bad = `"${["jo", "realcompany.com"].join("@")}"`;
    const root = fixture({ "entities/ported/a.test.ts": bad, "entities/ported/seed.sql": bad, "entities/ported/f.json": bad });
    expect(checkClientData(root).problems).toHaveLength(3);
  });

  it("refuses a client's name in a file's path", () => {
    const root = fixture({ "entities/ported/acme-homes/a.ts": "" });
    expect(checkClientData(root).problems[0]).toMatch(/the file's own name: client name/);
  });

  it("refuses a binary file until it is allowed by path, with a reason", () => {
    const files = { "entities/ported/logo.png": Buffer.from([0x89, 0, 1]) };
    expect(checkClientData(fixture(files)).problems[0]).toMatch(/a binary file cannot be checked/);
    const allow = [{ file: "entities/ported/logo.png", why: "A drawing made for the module." }];
    expect(checkClientData(fixture(files, { allow })).problems).toEqual([]);
  });

  it("keeps a value allowed under one folder refused everywhere else, that folder's name included", () => {
    const link = ["https:/", "realproduct.com", "api"].join("/");
    const files = { "entities/ported/adapters/a.ts": `get("${link}")`, "entities/ported/lib/b.ts": `get("${link}")`, "entities/ported/adapters-old/c.ts": `get("${link}")` };
    const allow = [{ value: link, under: "entities/ported/adapters/", why: "The product's public address." }];
    expect(checkClientData(fixture(files, { allow })).problems.map((p) => p.split(":")[0])).toEqual(["entities/ported/adapters-old/c.ts", "entities/ported/lib/b.ts"]);
  });

  it("refuses an exception with no reason", () => {
    const root = fixture({ "entities/ported/a.ts": "" }, { allow: [{ value: "x" }] });
    expect(checkClientData(root).problems[0]).toMatch(/has no "why"/);
  });

  it("fails when a listed module is missing, so a rename cannot switch the check off", () => {
    expect(checkClientData(fixture({})).problems[0]).toMatch(/not in the tree/);
  });

  it("lists the capitalised words a person reads for names", () => {
    const root = fixture({ "entities/ported/a.ts": "// Juniper asked Juniper's team\nconst Row = 1;" });
    expect(capitalisedWords(root, ["entities/ported"])).toEqual([["Juniper", 2], ["Row", 1]]);
  });
});

describe("the command", () => {
  it("exits 1 and never prints the value it found", () => {
    const value = ["jo", "realcompany.com"].join("@");
    const res = run(fixture({ "entities/ported/a.ts": `const e = "${value}";` }));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("entities/ported/a.ts:1: email: jo…");
    expect(res.stderr + res.stdout).not.toContain(value);
  });

  it("adds names from a terms file, and refuses one kept inside the repository", () => {
    const root = fixture({ "entities/ported/a.ts": "// Juniper asked\n", "terms.txt": "Juniper\n" });
    const outside = fixture({ "terms.txt": "Juniper\n" });
    expect(run(root).status).toBe(0);
    expect(run(root, "--terms", path.join(outside, "terms.txt")).status).toBe(1);
    const inside = run(root, "--terms", path.join(root, "terms.txt"));
    expect(inside.status).toBe(1);
    expect(inside.stderr).toMatch(/must sit outside the repository/);
  });

  it("masks a value to its first two characters and length", () => {
    expect(mask("abcdef")).toBe("ab… (6 characters)");
  });
});
