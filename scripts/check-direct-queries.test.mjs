// Exercises scripts/check-direct-queries.mjs against throwaway fixture trees, so
// the assertions hold however the real repo's counts move. Every run of the
// command passes `--root`, never the working directory: git hooks export
// GIT_DIR, and a test that leans on the cwd can end up reading the real tree.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { BASELINE_FILE, collect, compare, countsOf, loadBaseline, ownerOf, queriesDirectly, writeBaseline } from "./check-direct-queries.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "check-direct-queries.mjs");
const QUERY = `export const rows = () => db.from("things").select("id");\n`;

const tmpDirs = [];
function fixture(files, baseline) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "direct-queries-"));
  tmpDirs.push(root);
  const all = baseline ? { ...files, [BASELINE_FILE]: JSON.stringify(baseline) } : files;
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

describe("what counts as a query", () => {
  it("sees a literal table, a name, a chain over lines and a typed call", () => {
    for (const s of [`db.from("a")`, `db.from(TABLE)`, `db\n  .from("a")`, `db.from<Row>("a")`, `client()\n    .from(\`a\`)`, `db?.from("a")`]) {
      expect(queriesDirectly(s), s).toBe(true);
    }
  });
  it("leaves the standard library, storage and comments alone", () => {
    for (const s of [`Array.from(rows)`, `Buffer.from("a")`, `new Set(Uint8Array.from([1]))`, `db.storage.from("bucket")`, `// db.from("a")`, `/* db.from("a") */`]) {
      expect(queriesDirectly(s), s).toBe(false);
    }
  });
  it("still sees a query beside an Array.from", () => {
    expect(queriesDirectly(`Array.from(x); db.from("a")`)).toBe(true);
  });
});

describe("whose count a file joins", () => {
  it("names the entity, the kernel or app, and nobody for a data folder", () => {
    expect(ownerOf("entities/crm/lib/deals.ts")).toBe("crm");
    expect(ownerOf("kernel/audit/audit.ts")).toBe("kernel");
    expect(ownerOf("app/api/x/route.ts")).toBe("app");
    expect(ownerOf("entities/crm/data/deals.ts")).toBeNull();
    expect(ownerOf("kernel/data/read.ts")).toBeNull();
  });
  it("does not take a data folder deeper in the entity for the entity's own", () => {
    expect(ownerOf("entities/crm/lib/data/deals.ts")).toBe("crm");
  });
});

describe("the ratchet", () => {
  const files = { "entities/crm/lib/a.ts": QUERY, "entities/crm/lib/b.ts": QUERY, "entities/crm/data/c.ts": QUERY, "entities/crm/lib/a.test.ts": QUERY };

  it("counts files outside data/, tests left out", () => {
    expect(countsOf(collect(fixture(files)))).toEqual({ crm: 2 });
  });
  it("counts a file once however many queries it holds", () => {
    expect(countsOf(collect(fixture({ "entities/crm/lib/a.ts": QUERY + QUERY })))).toEqual({ crm: 1 });
  });
  it("fails on a planted new file, and says where the query belongs", () => {
    const res = run(fixture(files, { crm: 1 }));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("crm: 2 file(s) query the database directly, baseline 1. Put the new query in entities/crm/data/");
  });
  it("fails for an owner the baseline has never seen", () => {
    expect(compare({ fresh: 1 }, {})).toHaveLength(1);
  });
  it("fails on a fall nobody recorded, except in the fork", () => {
    expect(compare({ crm: 1 }, { crm: 2 })[0]).toMatch(/Stale/);
    expect(compare({}, { crm: 2 })[0]).toMatch(/Stale/);
    expect(compare({ crm: 1 }, { crm: 2 }, { fork: true })).toEqual([]);
    expect(compare({ crm: 3 }, { crm: 2 }, { fork: true })).toHaveLength(1);
  });
  it("passes at the baseline", () => {
    expect(run(fixture(files, { crm: 2 })).status).toBe(0);
  });
});

describe("writing the baseline", () => {
  it("records a fall and refuses a rise", () => {
    const fell = fixture({ "entities/crm/lib/a.ts": QUERY }, { crm: 3 });
    expect(writeBaseline(fell).written).toBe(true);
    expect(loadBaseline(fell)).toEqual({ crm: 1 });

    const rose = fixture({ "entities/crm/lib/a.ts": QUERY }, { crm: 0 });
    expect(writeBaseline(rose)).toEqual({ written: false, raises: ["crm 0 -> 1"] });
    expect(loadBaseline(rose)).toEqual({ crm: 0 });
    expect(run(rose, "--write-baseline").status).toBe(1);
    expect(writeBaseline(rose, { allowRaise: true }).written).toBe(true);
  });
});
