// Exercises scripts/check-portal-reads.mjs against throwaway fixture trees, so
// the assertions hold however the real portal's list shrinks. Every run of the
// command passes `--root`, never the working directory: git hooks export
// GIT_DIR, and a test that leans on the cwd can end up reading the real tree.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { APPROVED, BASELINE_FILE, collect, compare, HARMLESS, loadBaseline, writeBaseline } from "./check-portal-reads.mjs";
import { expectedHere } from "./fork-tree.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts/check-portal-reads.mjs");
const CLIENT = "kernel/data/supabase.ts";
const CLIENT_SOURCE = "export const supabase = make();\nexport const companyOs = supabase.schema('company_os');\nexport type Json = string;\n";
const TAKES = `import { companyOs } from "@/kernel/data/supabase";\n`;
const NEW = "entities/portal/lib/new.ts";

const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;

const tmpDirs = [];
function fixture(files, baseline) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "portal-reads-"));
  tmpDirs.push(root);
  const all = { [CLIENT]: CLIENT_SOURCE, ...files, ...(baseline ? { [BASELINE_FILE]: JSON.stringify(baseline) } : {}) };
  for (const [rel, source] of Object.entries(all)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, source);
  }
  return root;
}
const run = (root, ...args) => spawnSync("node", [SCRIPT, "--root", root, ...args], { encoding: "utf8", env });
const foundIn = (files) => Object.keys(collect(fixture(files)));
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the command", () => {
  it("fails on a planted new portal file, names it, and says where the read belongs", () => {
    const res = run(fixture({ [NEW]: TAKES, "entities/portal/lib/old.ts": TAKES }, ["entities/portal/lib/old.ts"]));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${NEW}: takes companyOs from kernel/data/supabase`);
    expect(res.stderr).toContain("entities/portal/lib/data.ts");
    expect(res.stderr).not.toContain("old.ts");
  });
  it("passes when every file that takes the client is listed", () => {
    const res = run(fixture({ "entities/portal/lib/old.ts": TAKES }, ["entities/portal/lib/old.ts"]));
    expect(res.status, res.stderr).toBe(0);
  });
  it("lets the approved path take the client", () => {
    expect(foundIn({ "entities/portal/lib/data.ts": TAKES })).toEqual([]);
  });
});

describe("every spelling of the import is refused", () => {
  const spellings = {
    "the alias": `import { companyOs } from "@/kernel/data/supabase";`,
    "single quotes, no spaces": `import{companyOs}from'@/kernel/data/supabase';`,
    "several lines and a rename": `import {\n  type Json,\n  companyOs as db,\n} from "@/kernel/data/supabase";`,
    "no semicolon on the line before": `export const a = 1\nimport { companyOs } from "@/kernel/data/supabase"`,
    "a relative path": `import { companyOs } from "../../../kernel/data/supabase";`,
    "a file extension": `import { companyOs } from "@/kernel/data/supabase.ts";`,
    "an alias path that climbs": `import { companyOs } from "@/entities/../kernel/data/supabase";`,
    "a namespace": `import * as data from "@/kernel/data/supabase";`,
    "a default beside a namespace": `import d, * as data from "@/kernel/data/supabase";`,
    "a bare import": `import "@/kernel/data/supabase";`,
    "a dynamic import": `const { companyOs } = await import("@/kernel/data/supabase");`,
    "a dynamic import in a template": "const m = await import(`@/kernel/data/supabase`);",
    "a dynamic import built at run time": `const m = await import("@/kernel/data/" + name);`,
    "a dynamic import of a variable": `const m = await import(where);`,
    "a require": `const { companyOs } = require("@/kernel/data/supabase");`,
    "a named re-export": `export { companyOs } from "@/kernel/data/supabase";`,
    "a star re-export": `export * from "@/kernel/data/supabase";`,
    "a client built by hand": `import { createClient } from "@supabase/supabase-js";`,
    "the secret key": `const key = process.env.SUPABASE_SECRET_KEY;`,
  };
  for (const [what, source] of Object.entries(spellings)) {
    it(what, () => expect(foundIn({ [NEW]: source })).toEqual([NEW]));
  }

  it("each client the real file exports, whatever it is called", () => {
    const real = fs.readFileSync(path.join(ROOT, CLIENT), "utf8");
    const clients = [...real.matchAll(/^export const (\w+)/gm)].map((m) => m[1]);
    expect(clients).toEqual(expect.arrayContaining(["supabase", "companyOs", "htt", "supabaseUntyped", "companyOsUntyped"]));
    for (const name of [...clients, "aClientAddedLater"]) {
      expect(foundIn({ [NEW]: `import { ${name} } from "@/kernel/data/supabase";` }), name).toEqual([NEW]);
    }
    // A name on the harmless list is a type or a plain function in the real file, never a client.
    for (const name of HARMLESS) expect(real, name).toMatch(new RegExp(`^export (?:type ${name}\\b|type \\{ ${name} \\}|function ${name}\\b)`, "m"));
  });
});

describe("a module that passes the client on is treated as the client", () => {
  const useOf = (name, spec) => `import { ${name} } from "${spec}";`;
  const doors = {
    "a named re-export under another name": [`export { companyOs as db } from "@/kernel/data/supabase";`, "db"],
    "a star re-export": [`export * from "@/kernel/data/supabase";`, "companyOs"],
    "an import, then an export": [`${TAKES}export { companyOs as db };`, "db"],
    "a constant": [`${TAKES}export const db = companyOs;`, "db"],
    "a constant through another": [`${TAKES}const inner = companyOs;\nexport const db = inner;`, "db"],
    "another schema of it": [`import { supabase } from "./supabase";\nexport const db = supabase.schema("x");`, "db"],
  };
  for (const [what, [source, name]] of Object.entries(doors)) {
    it(what, () => {
      expect(foundIn({ "kernel/data/door.ts": source, [NEW]: useOf(name, "@/kernel/data/door") })).toEqual([NEW]);
    });
  }
  it("through two doors, an index file among them", () => {
    const files = {
      "kernel/data/door.ts": `export { companyOs as db } from "./supabase";`,
      "entities/crm/index.ts": `export { db as crmDb } from "@/kernel/data/door";`,
      [NEW]: useOf("crmDb", "@/entities/crm"),
    };
    expect(foundIn(files)).toEqual([NEW]);
  });
  it("from the approved path itself", () => {
    expect(foundIn({ "entities/portal/lib/data.ts": `${TAKES}export { companyOs };`, [NEW]: useOf("companyOs", "./data") })).toEqual([NEW]);
  });
  it("leaves alone the other names of that module, and a module that only reads with the client", () => {
    const files = {
      "kernel/data/door.ts": `${TAKES}export { companyOs as db };\nexport const LIMIT = 5;`,
      "entities/crm/index.ts": `${TAKES}export const deals = companyOs.from("deals").select("id");`,
      [NEW]: `${useOf("LIMIT", "@/kernel/data/door")}\n${useOf("deals", "@/entities/crm")}`,
    };
    expect(foundIn(files)).toEqual([]);
  });
});

describe("what is not refused", () => {
  it("types, the argument helper, the visitor's own session clients, comments and tests", () => {
    const files = {
      "entities/portal/lib/a.ts": `import type { Json } from "@/kernel/data/supabase";`,
      "entities/portal/lib/b.ts": `import { type Json, rpcArgs } from "@/kernel/data/supabase";`,
      "entities/portal/lib/c.ts": `import { createSessionClient } from "@/kernel/data/supabase/server";`,
      "entities/portal/lib/d.ts": `import { createBrowserSupabase } from "@/kernel/data/supabase/browser";`,
      "entities/portal/lib/e.ts": `// import { companyOs } from "@/kernel/data/supabase";`,
      "entities/portal/lib/f.ts": `import { portalRead } from "./data";`,
      "entities/portal/lib/g.ts": `import type { SupabaseClient } from "@supabase/supabase-js";`,
      "entities/portal/lib/h.test.ts": TAKES,
      "entities/crm/lib/deals.ts": TAKES,
    };
    expect(foundIn(files)).toEqual([]);
  });
});

describe("the list only shrinks", () => {
  const found = { [NEW]: ["takes companyOs"] };
  it("fails on an entry whose file no longer takes the client, except in the fork", () => {
    expect(compare({}, [NEW])[0]).toMatch(/Stale/);
    expect(compare({}, [NEW], { fork: true })).toEqual([]);
    expect(compare(found, [], { fork: true })).toHaveLength(1);
  });
  it("fails on an entry main does not carry, unless the file was renamed", () => {
    expect(compare(found, [NEW], { onMain: [] })[0]).toMatch(/not on the list on main/);
    expect(compare(found, [NEW], { onMain: [NEW] })).toEqual([]);
    const old = "entities/portal/lib/old.ts";
    expect(compare(found, [NEW], { onMain: [old], renamedFrom: { [NEW]: old } })).toEqual([]);
    expect(compare({ ...found, [old]: ["x"] }, [NEW, old], { onMain: [old], renamedFrom: { [NEW]: old } })).toHaveLength(1);
  });
  it("fails the command when a new file is written onto the list by hand", () => {
    const root = fixture({ "entities/portal/lib/old.ts": TAKES }, ["entities/portal/lib/old.ts"]);
    const git = (...args) =>
      execFileSync(
        "git",
        ["-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args],
        { cwd: root, env, stdio: "ignore" },
      );
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "main");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    expect(run(root).status).toBe(0);

    fs.writeFileSync(path.join(root, NEW), TAKES);
    fs.writeFileSync(path.join(root, BASELINE_FILE), JSON.stringify([NEW, "entities/portal/lib/old.ts"]));
    const res = run(root);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${NEW}: not on the list on main`);
  });
  it("records a fall, and refuses to write a rise", () => {
    const fell = fixture({ [NEW]: TAKES }, [NEW, "entities/portal/lib/gone.ts"]);
    expect(run(fell, "--write-baseline").status).toBe(0);
    expect(loadBaseline(fell)).toEqual([NEW]);

    const rose = fixture({ [NEW]: TAKES }, []);
    expect(writeBaseline(rose)).toEqual({ written: false, added: [NEW] });
    expect(run(rose, "--write-baseline").status).toBe(1);
    expect(loadBaseline(rose)).toEqual([]);
  });
});

describe("the approved files", () => {
  it("each exists and says why it may take the client", () => {
    for (const [file, why] of Object.entries(APPROVED)) {
      if (expectedHere(ROOT, file)) expect(fs.existsSync(path.join(ROOT, file)), file).toBe(true);
      expect(why.trim().length, file).toBeGreaterThan(20);
    }
  });

  // An approved file is not counted, so one that stopped taking the client
  // would stay allowed to take it again without anybody deciding it. The gate
  // is asked about each under a name it has not approved.
  it("each still takes the client", () => {
    for (const file of Object.keys(APPROVED)) {
      if (!expectedHere(ROOT, file)) continue;
      const copy = path.posix.join(path.posix.dirname(file), "copy.ts");
      expect(foundIn({ [copy]: fs.readFileSync(path.join(ROOT, file), "utf8") }), file).toEqual([copy]);
    }
  });

  // The staff survey list returns every row, and may only because no page a
  // client can open uses it: inside the portal, its door alone names it.
  it("the staff survey list is used by no portal page", () => {
    const users = fs
      .readdirSync(path.join(ROOT, "entities/portal"), { recursive: true })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== path.join("lib", "lists.ts"))
      .filter((file) => fs.readFileSync(path.join(ROOT, "entities/portal", file), "utf8").includes("surveyListPage"));
    expect(users).toEqual(expectedHere(ROOT, "entities/portal/index.ts") ? ["index.ts"] : []);
  });

  // An approval covers the whole file, so a second read added there would be
  // approved unseen. It belongs somewhere else, or here with its own reason.
  it("the staff survey list is all that its approved file gives out", () => {
    const file = "entities/portal/lib/lists.ts";
    if (!expectedHere(ROOT, file)) return;
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    expect(source.match(/^export .*$/gm)?.map((line) => line.replace(/[<(].*$/, ""))).toEqual(["export function surveyListPage"]);
  });
});
