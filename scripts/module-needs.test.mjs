// Exercises what scripts/copy-module.mjs says a module needs from the checkout
// it arrives in: shared files, packages, tables, columns and permissions. As in
// copy-module.test.mjs, one throwaway tree stands for each checkout.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { copyModule, drift, loadRecord } from "./copy-module.mjs";
import { TYPES_FILE, generatedTables } from "./module-needs.mjs";

const tmpDirs = [];
function put(root, files) {
  for (const [rel, source] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, source);
  }
}
function tree(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "module-needs-"));
  tmpDirs.push(root);
  put(root, files);
  return root;
}
const has = (root, rel) => fs.existsSync(path.join(root, rel));
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const SLUG = "kernel/config/slug.ts";
const USES_SLUG = { "entities/lessons/index.ts": 'import { slug } from "@/kernel/config/slug";\nexport const a = slug("A");\n' };

describe("shared code", () => {
  it("stops a copy when a shared file is missing, names it, and writes nothing", () => {
    const from = tree({ ...USES_SLUG, [SLUG]: "export const slug = (s) => s;\n" });
    const to = tree();
    const { problems } = copyModule(from, to, "lessons");
    expect(problems).toEqual([expect.stringContaining(`${SLUG}: missing here`)]);
    expect(problems[0]).toContain("entities/lessons/index.ts");
    expect(problems[0]).toContain("--with-shared");
    expect(has(to, "entities")).toBe(false);
  });

  it("names a shared file that is here, and says when its text is not the same", () => {
    const from = tree({ ...USES_SLUG, [SLUG]: "export const slug = (s) => s;\n" });
    const same = copyModule(from, tree({ [SLUG]: "export const slug = (s) => s;\r\n" }), "lessons");
    expect(same.needs.shared).toMatchObject([{ path: SLUG, state: "same" }]);
    const older = copyModule(from, tree({ [SLUG]: "export function slug() {}\n" }), "lessons");
    expect(older.problems).toEqual([]);
    expect(older.needs.shared).toMatchObject([{ path: SLUG, state: "differs" }]);
  });

  it("stops when the file here does not have the name the module imports", () => {
    const from = tree({ ...USES_SLUG, [SLUG]: "export const slug = (s) => s;\n" });
    const { problems } = copyModule(from, tree({ [SLUG]: "export const toSlug = (s) => s;\n" }), "lessons");
    expect(problems).toEqual([expect.stringMatching(/kernel\/config\/slug\.ts: does not export slug here/)]);
  });

  it("finds a name that arrives through a re-export", () => {
    const from = tree({ ...USES_SLUG, [SLUG]: "export const slug = 1;\n" });
    const to = tree({ [SLUG]: 'export * from "./words";\n', "kernel/config/words.ts": "const x = 1;\nexport { x as slug };\n" });
    expect(copyModule(from, to, "lessons").problems).toEqual([]);
  });

  it("does not take an import in a comment for a need", () => {
    const from = tree({ "entities/lessons/index.ts": '// import { slug } from "@/kernel/config/slug";\n', [SLUG]: "x" });
    expect(copyModule(from, tree(), "lessons").needs.shared).toEqual([]);
  });

  it("stops when a package the module imports is not installed here", () => {
    const pkg = (deps) => ({ "package.json": JSON.stringify({ dependencies: deps }) });
    const from = tree({ "entities/lessons/index.ts": 'import x from "@acme/sheets/read";\nimport "node:fs";\n', ...pkg({ "@acme/sheets": "1" }) });
    expect(copyModule(from, tree(pkg({})), "lessons").problems).toEqual([expect.stringContaining("package @acme/sheets")]);
    expect(copyModule(from, tree(pkg({ "@acme/sheets": "1" })), "lessons").problems).toEqual([]);
  });
});

describe("bringing the missing shared files too", () => {
  const source = () =>
    tree({ ...USES_SLUG, [SLUG]: 'import { trim } from "./trim";\nexport const slug = trim;\n', "kernel/config/trim.ts": "export const trim = 1;\n" });

  it("copies each with what it needs in turn, and the check then guards it", () => {
    const to = tree();
    expect(copyModule(source(), to, "lessons", { withShared: true }).problems).toEqual([]);
    expect(Object.keys(loadRecord(to, "lessons").shared)).toEqual([SLUG, "kernel/config/trim.ts"]);
    expect(drift(to, "lessons")).toEqual([]);
    put(to, { [SLUG]: "edited" });
    expect(drift(to, "lessons")).toEqual([`${SLUG}: changed here`]);
  });

  it("never writes over a shared file that was here already", () => {
    const to = tree({ [SLUG]: "export const slug = 'ours';\n" });
    copyModule(source(), to, "lessons", { withShared: true });
    expect(read(to, SLUG)).toBe("export const slug = 'ours';\n");
    expect(loadRecord(to, "lessons").shared).toEqual({});
  });

  it("replaces a file it brought the next time, in every record that names it", () => {
    const from = source();
    put(from, { "entities/other/index.ts": 'import { trim } from "@/kernel/config/trim";\n' });
    const to = tree();
    copyModule(from, to, "lessons", { withShared: true });
    fs.rmSync(path.join(to, "kernel/config/trim.ts"));
    copyModule(from, to, "other", { withShared: true });
    put(from, { "kernel/config/trim.ts": "export const trim = 2;\n" });
    expect(copyModule(from, to, "other").problems).toEqual([]);
    expect(read(to, "kernel/config/trim.ts")).toBe("export const trim = 2;\n");
    expect([...drift(to, "lessons"), ...drift(to, "other")]).toEqual([]);
  });

  it("never brings a file of another module", () => {
    const from = tree({ "entities/lessons/index.ts": 'import "@/entities/boards";\n', "entities/boards/index.ts": "export {};\n" });
    const to = tree();
    expect(copyModule(from, to, "lessons", { withShared: true }).problems).toEqual([expect.stringMatching(/entities\/boards\/index\.ts: missing here.*another module/)]);
    expect(has(to, "entities")).toBe(false);
  });
});

describe("a kernel folder", () => {
  const SYNC = { "kernel/sync/pages.ts": "export const pages = 1;\n", "kernel/sync/window.ts": "export const w = 1;\n" };
  const USES_SYNC = { "entities/lessons/index.ts": 'import { pages } from "@/kernel/sync/pages";\n' };

  it("travels whole, with its own record and check", () => {
    const to = tree();
    expect(copyModule(tree(SYNC), to, "kernel/sync").problems).toEqual([]);
    expect(Object.keys(loadRecord(to, "kernel/sync").files)).toEqual(["pages.ts", "window.ts"]);
    put(to, { "kernel/sync/window.ts": "edited" });
    expect(drift(to, "kernel/sync")).toEqual(["kernel/sync/window.ts: changed here"]);
  });

  it("is copied again itself, not patched by a module that needs a newer file of it", () => {
    const from = tree({ ...SYNC, ...USES_SYNC });
    const to = tree();
    copyModule(from, to, "kernel/sync");
    fs.rmSync(path.join(to, "kernel/sync/pages.ts"));
    expect(copyModule(from, to, "lessons", { withShared: true }).problems).toEqual([expect.stringMatching(/copy kernel\/sync again first/)]);
  });
});

describe("tables", () => {
  /** A generated types file holding these tables and their columns. */
  const types = (tables) => {
    const body = Object.entries(tables).map(([name, columns]) => {
      const row = columns.map((c) => `          ${c}: string | null`).join("\n");
      return `      ${name}: {\n        Row: {\n${row}\n        }\n        Insert: {\n          only_on_insert?: string\n        }\n      }`;
    });
    return `export type Database = {\n  company_os: {\n    Tables: {\n${body.join("\n")}\n    }\n    Functions: {\n      count_lessons: { Args: never; Returns: number }\n    }\n  }\n  public: {\n    Tables: {\n      elsewhere: {\n      }\n    }\n  }\n}\n`;
  };
  const MIGRATION = "supabase/migrations/20260101000000_lessons.sql";
  const source = (code = 'db.from("lessons").select("id, title");\n') =>
    tree({
      "entities.manifest.json": JSON.stringify({ entities: { lessons: { tables: ["lessons"] } } }),
      "entities/lessons/index.ts": code,
      "entities/lessons/permissions.ts": 'export const permissions = {\n  permissions: {\n    "lessons.run": "Run a lesson",\n  },\n};\n',
      [TYPES_FILE]: types({ lessons: ["id", "title"], people: ["id", "nickname"] }),
      [MIGRATION]: "create table company_os.lessons (id text, title text);\ninsert into p values ('lessons.run');\n",
      "supabase/migrations/20260102000000_people.sql": "-- not about lessons\ncreate table company_os.people (id text);\n",
    });

  it("reads tables, columns and functions of the company's own schema", () => {
    const tables = generatedTables(source());
    expect([...tables.keys()]).toEqual(["lessons", "people", "count_lessons"]);
    expect([...tables.get("lessons")]).toEqual(["id", "title"]);
  });

  it("stops when a table is missing, names its migration, and writes no migration", () => {
    const to = tree({ [TYPES_FILE]: types({ people: ["id"] }) });
    const { problems, needs } = copyModule(source(), to, "lessons", { withShared: true });
    expect(problems).toEqual([expect.stringMatching(/table lessons: missing here.*20260101000000_lessons\.sql/)]);
    expect(needs.migrations).toEqual([{ file: MIGRATION, here: false }]);
    expect(has(to, "supabase")).toBe(false);
    expect(has(to, "entities")).toBe(false);
  });

  it("stops on a missing column the code names, and only notes one it does not", () => {
    const to = tree({ [TYPES_FILE]: types({ lessons: ["id"], people: ["id"] }) });
    expect(copyModule(source(), to, "lessons").problems).toEqual([expect.stringContaining("column lessons.title: missing here")]);
    const unused = copyModule(source('// title\ndb.from("lessons").select("id");\n'), to, "lessons");
    expect(unused.problems).toEqual([]);
    expect(unused.needs.notes.join("\n")).toContain("column lessons.title: missing here");
  });

  it("stops when a table the module only reads is missing", () => {
    const to = tree({ [TYPES_FILE]: types({ lessons: ["id", "title"] }) });
    expect(copyModule(source('db.from("people").select("id");\n'), to, "lessons").problems).toEqual([expect.stringContaining("table people: missing here")]);
  });

  it("accepts tables that arrived under another migration's name, and notes a permission no SQL here gives", () => {
    const to = tree({ [TYPES_FILE]: types({ lessons: ["id", "title"], people: ["id"] }), "supabase/01-schema.sql": "create table company_os.lessons ();\n" });
    const first = copyModule(source(), to, "lessons");
    expect(first.problems).toEqual([]);
    expect(first.needs.notes).toEqual([expect.stringContaining("permission lessons.run")]);
    put(to, { [MIGRATION]: "insert into p values ('lessons.run');\n" });
    const second = copyModule(source(), to, "lessons");
    expect(second.needs.notes).toEqual([]);
    expect(second.needs.migrations).toEqual([{ file: MIGRATION, here: true }]);
  });
});
