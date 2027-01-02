// Exercises scripts/copy-module.mjs between throwaway trees: one stands for the
// checkout a module is written in, the other for the one it is copied into.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { RECORD, copiedModules, copyModule, drift, loadRecord, plan } from "./copy-module.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "copy-module.mjs");
const tmpDirs = [];
function tree(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "copy-module-"));
  tmpDirs.push(root);
  put(root, files);
  return root;
}
function put(root, files) {
  for (const [rel, source] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, source);
  }
}
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
function run(...args) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  return spawnSync("node", [SCRIPT, ...args], { encoding: "utf8", env });
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const MODULE = { "entities/lessons/index.ts": "export const a = 1;\n", "entities/lessons/lib/play.ts": "export const b = 2;\n" };

describe("a copy", () => {
  it("brings the module and nothing else, and records each file", () => {
    const from = tree({ ...MODULE, "entities/other/index.ts": "x", "kernel/a.ts": "x" });
    const to = tree();
    expect(copyModule(from, to, "lessons")).toMatchObject({ problems: [], write: ["index.ts", "lib/play.ts"], remove: [] });
    expect(read(to, "entities/lessons/lib/play.ts")).toBe("export const b = 2;\n");
    expect(fs.existsSync(path.join(to, "entities/other"))).toBe(false);
    expect(fs.existsSync(path.join(to, "kernel"))).toBe(false);
    expect(Object.keys(loadRecord(to, "lessons").files)).toEqual(["index.ts", "lib/play.ts"]);
    expect(drift(to, "lessons")).toEqual([]);
  });

  it("replaces what changed and removes what is gone, the next time", () => {
    const from = tree(MODULE);
    const to = tree();
    copyModule(from, to, "lessons");
    put(from, { "entities/lessons/index.ts": "export const a = 3;\n" });
    fs.rmSync(path.join(from, "entities/lessons/lib/play.ts"));
    expect(plan(from, to, "lessons")).toMatchObject({ write: ["index.ts"], remove: ["lib/play.ts"] });
    copyModule(from, to, "lessons");
    expect(read(to, "entities/lessons/index.ts")).toBe("export const a = 3;\n");
    expect(fs.existsSync(path.join(to, "entities/lessons/lib/play.ts"))).toBe(false);
  });

  it("never writes or removes a file this side owns, a folder included", () => {
    const from = tree({ ...MODULE, "entities/lessons/permissions.ts": "theirs" });
    const to = tree({
      "entities/lessons/permissions.ts": "ours",
      "entities/lessons/seed/first.sql": "ours",
      [`entities/lessons/${RECORD}`]: JSON.stringify({ own: ["permissions.ts", "seed/"], files: {} }),
    });
    copyModule(from, to, "lessons");
    expect(read(to, "entities/lessons/permissions.ts")).toBe("ours");
    expect(read(to, "entities/lessons/seed/first.sql")).toBe("ours");
    expect(loadRecord(to, "lessons").own).toEqual(["permissions.ts", "seed/"]);
    expect(drift(to, "lessons")).toEqual([]);
  });

  it("writes nothing on a dry run", () => {
    const to = tree();
    expect(copyModule(tree(MODULE), to, "lessons", { dryRun: true }).write).toHaveLength(2);
    expect(fs.existsSync(path.join(to, "entities"))).toBe(false);
  });

  it("refuses a missing module, a name that is a path, the same folder, and a copy of a copy", () => {
    const from = tree(MODULE);
    const to = tree();
    expect(copyModule(from, to, "ghost").problems[0]).toMatch(/no entities\/ghost/);
    expect(copyModule(from, to, "../kernel").problems[0]).toMatch(/name the module/);
    expect(copyModule(from, to, "kernel/../entities").problems[0]).toMatch(/name the module/);
    expect(copyModule(from, to, undefined).problems[0]).toMatch(/name the module/);
    expect(copyModule(from, from, "lessons").problems[0]).toMatch(/same folder/);
    copyModule(from, to, "lessons");
    expect(copyModule(to, tree(), "lessons").problems[0]).toMatch(/itself a copy/);
  });
});

describe("client data stops a copy", () => {
  const CONFIG = "scripts/client-data-modules.json";
  const list = JSON.stringify({ modules: [], names: ["Acme Homes"], allow: [] });

  it("copies nothing when the source holds any, and leaves what was here", () => {
    const from = tree({ ...MODULE, "entities/lessons/lib/play.test.ts": `const e = "${["jo", "realcompany.com"].join("@")}";` });
    const to = tree({ [CONFIG]: list, "entities/lessons/index.ts": "before" });
    expect(copyModule(from, to, "lessons").problems).toEqual([expect.stringContaining("entities/lessons/lib/play.test.ts:1: email")]);
    expect(read(to, "entities/lessons/index.ts")).toBe("before");
    expect(loadRecord(to, "lessons")).toBeNull();
  });

  it("reads this side's list of client names, not the source's", () => {
    const from = tree({ "entities/lessons/index.ts": "// for Acme Homes\n" });
    expect(copyModule(from, tree({ [CONFIG]: list }), "lessons").problems).toHaveLength(1);
    expect(copyModule(from, tree(), "lessons").problems).toEqual([]);
  });
});

describe("the check", () => {
  it("passes a tree with no copied module", () => {
    expect(copiedModules(tree(MODULE))).toEqual([]);
    expect(run("--check", "--root", tree(MODULE)).status).toBe(0);
  });

  it("fails on a planted edit, a missing file and an added one", () => {
    const to = tree();
    copyModule(tree(MODULE), to, "lessons");
    expect(run("--check", "--root", to).status).toBe(0);
    put(to, { "entities/lessons/index.ts": "edited", "entities/lessons/extra.ts": "x" });
    fs.rmSync(path.join(to, "entities/lessons/lib/play.ts"));
    const res = run("--check", "--root", to);
    expect(res.status).toBe(1);
    for (const line of ["index.ts: changed here", "lib/play.ts: missing", "extra.ts: added here"]) expect(res.stderr).toContain(line);
  });

  it("does not take a checkout's CRLF line endings for an edit", () => {
    const to = tree();
    copyModule(tree(MODULE), to, "lessons");
    put(to, { "entities/lessons/index.ts": "export const a = 1;\r\n" });
    expect(drift(to, "lessons")).toEqual([]);
  });
});

describe("the command", () => {
  it("copies, says what it did, and exits 1 without a source", () => {
    const to = tree();
    const res = run("lessons", "--from", tree(MODULE), "--root", to);
    expect(res.stderr).toBe("");
    expect(res.stdout).toContain("copied: 2 to write, 0 to remove, 2 in the module");
    expect(copiedModules(to)).toEqual(["lessons"]);
    expect(run("lessons", "--root", to).status).toBe(1);
  });

  it("names what is missing, writes nothing and exits 1", () => {
    const from = tree({ "entities/lessons/index.ts": 'import "@/kernel/a";\n', "kernel/a.ts": "export {};\n" });
    const to = tree();
    const res = run("lessons", "--from", from, "--root", to);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("shared     kernel/a.ts: missing here");
    expect(res.stderr).toContain("nothing was copied");
    expect(copiedModules(to)).toEqual([]);
    expect(run("lessons", "--from", from, "--root", to, "--with-shared").status).toBe(0);
  });
});
