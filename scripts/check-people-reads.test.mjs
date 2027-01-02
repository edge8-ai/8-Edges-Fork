// Exercises scripts/check-people-reads.mjs against throwaway fixture trees, so
// the assertions hold however the real list shrinks. Every run of the command
// passes `--root`, never the working directory: git hooks export GIT_DIR, and a
// test that leans on the cwd can end up reading the real tree.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { BASELINE_FILE, collect, compareDirect, compareEmbeds, EXCEPTIONS, loadBaseline, OWNER, WRITER, writeBaseline } from "./check-people-reads.mjs";
import { TYPES_FILE } from "./check-table-ownership.mjs";
import { expectedHere } from "./fork-tree.mjs";
import { lex } from "./lex-source.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts/check-people-reads.mjs");
const NEW = "entities/crm/lib/new.ts";
const EMBED = 'export const read = () => db.from("deals").select("id, owner:people!owner_id(full_name)");\n';

const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;

const tmpDirs = [];
function fixture(files, baseline) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "people-reads-"));
  tmpDirs.push(root);
  for (const [rel, source] of Object.entries({ ...files, ...(baseline ? { [BASELINE_FILE]: JSON.stringify(baseline) } : {}) })) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, source);
  }
  return root;
}
const run = (root, ...args) => spawnSync("node", [SCRIPT, "--root", root, ...args], { encoding: "utf8", env });
/** What the check finds in the new file: the names of the tables queried, and the count of selects that reach one. */
const directIn = (source, others = {}) => Object.keys(collect(fixture({ [NEW]: source, ...others })).direct[NEW] ?? {});
const embedsIn = (source, others = {}) =>
  Object.fromEntries(Object.entries(collect(fixture({ [NEW]: source, ...others })).embeds[NEW] ?? {}).map(([table, lines]) => [table, lines.length]));
const UNKNOWN = "a table it cannot work out";

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the command", () => {
  it("fails on a planted query, names its file and line, and says where the read belongs", () => {
    for (const table of ["people", "team_members"]) {
      const res = run(fixture({ [NEW]: `// a new file\nexport const read = () => companyOs.from("${table}").select("id");\n` }));
      expect(res.status).toBe(1);
      expect(res.stderr).toContain(`${NEW}:2: queries ${table}`);
      expect(res.stderr).toContain("kernel/data/people.ts");
    }
  });
  it("fails on a query whose table it cannot work out", () => {
    const res = run(fixture({ [NEW]: 'export const read = (table: string) => db.from(table).select("id");\n' }));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${NEW}:1: queries ${UNKNOWN}`);
  });
  it("fails on a write that does not go through the kernel's writers", () => {
    const res = run(fixture({ [NEW]: 'export const save = (id: string) => db.from("people").update({ city: null }).eq("id", id);\n' }));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${NEW}:1: queries people`);
  });
  it("fails on an exception that names more queries than its file still makes", () => {
    const [file] = Object.keys(EXCEPTIONS);
    if (!file) return;
    const res = run(fixture({ [file]: "export {};\n" }));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${file}: queries`);
    expect(res.stderr).toMatch(/Stale: correct EXCEPTIONS/);
  });
  it("passes a tree that queries neither", () => {
    const res = run(fixture({ [NEW]: 'export const read = () => companyOs.from("deals").select("id");\n' }));
    expect(res.status, res.stderr).toBe(0);
  });
  it("lets the kernel's own reads query, and no other kernel file", () => {
    const source = 'export const read = () => companyOs.from("people").select("id");\n';
    const { direct } = collect(fixture({ "kernel/data/people.ts": source, "kernel/data/new.ts": source }));
    expect(Object.keys(direct)).toEqual(["kernel/data/new.ts"]);
  });
});

describe("every spelling of the query is refused", () => {
  const spellings = {
    "double quotes": 'companyOs.from("people").select("id");',
    "single quotes": "companyOs.from('people').select('id');",
    "a template": "companyOs.from(`people`).select(`id`);",
    "a line break before the call": 'companyOs\n    .from("people")\n    .select("id");',
    "a line break inside the call": 'companyOs.from(\n  "people",\n).select("id");',
    "a comment inside the call": 'companyOs.from(/* who */ "people").select("id");',
    "a client under another name": 'const db = companyOs;\nexport const rows = db.from("people").select("id");',
    "a client worked out in place": 'client().schema("company_os").from("people").select("id");',
    "an optional call": 'db?.from?.("people").select("id");',
    "a row type": 'db.from<Row>("people").select("id");',
    "a row type with one of its own inside": 'db.from<Pick<Row, "id">>("people").select("id");',
    "a method said to be there": 'db.from!("people").select("id");',
    "a constant that is also handed to a function and tested": 'const T = "people";\nlog(T, { T });\nif (T) {\n  db.from(T).select("id");\n}',
    "the name of the method in brackets": 'db["from"]("people").select("id");',
    "a write": 'db.from("people").update({ full_name: "x" }).eq("id", id);',
    "a query inside a template": 'const line = `${(await db.from("people").select("id")).data.length} on file`;',
    "a constant": 'const TABLE = "people";\ndb.from(TABLE).select("id");',
    "a constant with a type, written as const": 'export const TABLE: string = "people" as const;\ndb.from(TABLE).select("id");',
    "a constant through another": 'const A = "people";\nconst B = A;\ndb.from(B).select("id");',
    "a member of a constant object": 'const T = { deals: "deals", who: "people" } as const;\ndb.from(T.who).select("id");',
    "after an address in a string": 'const at = "https://a.test/*";\ndb.from("people").select("id"); /* end */',
    "after an apostrophe in the text of a page": '<p>Don\'t</p>;\ndb.from("people").select("id");',
    "after a backtick in a regular expression": 'const tick = /[`"]/;\ndb.from("people").select("id");',
  };
  for (const [what, source] of Object.entries(spellings)) {
    it(what, () => expect(directIn(source)).toEqual(["people"]));
  }

  it("a constant imported from another file, under another name and through a second file", () => {
    const others = {
      "kernel/config/tables.ts": 'export const MEMBERS = "team_members";\n',
      "entities/crm/lib/names.ts": 'export { MEMBERS as STAFF } from "@/kernel/config/tables";\n',
    };
    expect(directIn('import { MEMBERS as T } from "@/kernel/config/tables";\ndb.from(T).select("id");', others)).toEqual(["team_members"]);
    expect(directIn('import { STAFF } from "./names";\ndb.from(STAFF).select("id");', others)).toEqual(["team_members"]);
  });

  it.each([
    ["a parameter", "export const read = (table: string) => db.from(table).select();"],
    ["a parameter that shares its name with a constant", 'const table = "goals";\nexport function read(table: string) {\n  return db.from(table).select();\n}'],
    ["a parameter with no type of its own", 'const table = "goals";\nexport const read: Read = (db, table) => db.from(table).select();'],
    ["a lone parameter", 'const table = "goals";\nnames.map(table => db.from(table).select());'],
    ["a parameter of a method", 'const table = "goals";\nconst reads = {\n  one(db, table = "deals") {\n    return db.from(table).select();\n  },\n};'],
    ["a name taken out of a parameter", 'const table = "goals";\nexport async function read({ table }: Ask): Promise<{ ok: boolean }> {\n  return db.from(table).select();\n}'],
    ["a name taken out of an object", 'const table = "goals";\nfunction read(ask) {\n  const { at: [table], ...rest } = ask;\n  return db.from(table).select();\n}'],
    ["a loop's own name", 'const table = "goals";\nfor (const table of names) await db.from(table).select();'],
    ["a choice", 'db.from(staff ? "team_members" : "deals").select("id");'],
    ["a variable that changes", 'let t = "deals";\nt = "people";\ndb.from(t).select("id");'],
    ["a name put together", 'db.from("peo" + "ple").select("id");'],
    ["a template put together", "db.from(`peo${rest}`).select(`id`);"],
  ])("%s, because it may be either table", (_what, source) => {
    expect(directIn(source)).toEqual([UNKNOWN]);
  });
});

describe("what is not a query on either table", () => {
  it.each([
    ["a comment", '// db.from("people").select("id")\n/* db.from("team_members") */'],
    ["a string that holds the call", `const help = 'write db.from("people") in the kernel';`],
    ["a template that holds the call", 'const help = `write db.from("people") in the kernel`;'],
    ["a string that names the table", 'recordAudit({ table: "people", recordId: id });'],
    ["a sentence with a bracket after the word", 'const line = `${n} people (${m} new)`;\nconst more = "the best people (all of them)";'],
    ["a function named after the table", "const names = [people(ids), 1];"],
    ["another table", 'const T = "deals";\ndb.from(T).select("id");\ndb.from("people_sensitive").select("id");'],
    ["the standard library and storage", 'Array.from(rows);\nBuffer.from(text);\nsupabase.storage.from(bucket).list();'],
  ])("%s", (_what, source) => {
    expect(directIn(source)).toEqual([]);
    expect(embedsIn(source)).toEqual({});
  });
  it("a test", () => {
    expect(collect(fixture({ "entities/crm/lib/a.test.ts": 'db.from("people");' + EMBED }))).toEqual({ direct: {}, embeds: {}, readBacks: {} });
  });
});

describe("a write that reads the row back", () => {
  const readBackIn = (source, others = {}) => Object.keys(collect(fixture({ [NEW]: source, ...others })).readBacks[NEW] ?? {});

  it("fails the command when it asks for more than the id, and names the line of the select", () => {
    const res = run(fixture({ [NEW]: 'export const add = (row) =>\n  insertPeople(row)\n    .select("id, home_address")\n    .single();\n' }));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${NEW}:3: a write of people reads back more than the id`);
  });

  it.each([
    ["everything", 'updatePeople(patch).eq("id", id).select("*");', ["people"]],
    ["everything, by naming nothing", 'updatePeople(patch).eq("id", id).select();', ["people"]],
    ["other columns, after calls with calls inside them", 'updateTeamMembers({ a: f(1) })\n  .in("id", ids.map((x) => x.id))\n  .is("ended_at", null)\n  .select("id, end_date");', ["team_members"]],
    ["columns held in a constant", 'const COLUMNS = "id, phone";\nupsertPeople(row, { onConflict: "email" }).select(COLUMNS);', ["people"]],
    ["columns the check cannot work out", "deletePeople().eq(`id`, id).select(columns);", ["people"]],
    ["columns, with a row type", 'insertPeople(row).select<"id, email", Row>("id, email");', ["people"]],
    ["columns, through an optional call", 'insertPeople(row)?.select?.("email");', ["people"]],
    ["columns, with the method in brackets", 'insertPeople(row)["select"]("email");', ["people"]],
    ["columns, from a writer imported under another name", 'import { insertPeople as add } from "@/kernel/identity/writes";\nadd(row).select("email");', ["people"]],
    ["columns, from the module as a whole", 'import * as writes from "@/kernel/identity/writes";\nwrites.insertPeople(row).select("email");', ["people"]],
  ])("is refused when it asks for %s", (_what, source, tables) => {
    expect(readBackIn(source)).toEqual(tables);
  });

  it.each([
    ["the id", 'insertPeople(row).select("id").single();'],
    ["the id, over several lines", "updatePeople(patch)\n  .eq('id', id)\n  .select(\n    'id',\n  )\n  .maybeSingle();"],
    ["the id, held in a constant", 'const ONLY = "id";\ninsertPeople(row).select(ONLY);'],
    ["nothing", 'await updatePeople(patch).eq("id", id);\nconst deals = await db.from("deals").select("id, name");'],
    ["a write of another table", 'insertCompanies(row).select("id, name");'],
    ["a sentence about one", `const help = 'insertPeople(row).select("*")';\n// updatePeople(patch).select("*")`],
  ])("passes with %s", (_what, source) => {
    expect(readBackIn(source)).toEqual([]);
  });

  // The rule knows the writers by their names, so one added under another
  // pattern would pass unread.
  it("knows every writer of the two tables", () => {
    const source = fs.readFileSync(path.join(ROOT, "kernel/identity/writes.ts"), "utf8");
    const writers = [...source.matchAll(/export const (\w+) =(?:(?!export const)[\s\S])*?\.from\("(?:people|team_members)"\)/g)].map((m) => m[1]);
    expect(writers).toContain("upsertPeople");
    expect(writers.filter((name) => name.match(WRITER)?.[0] !== name)).toEqual([]);
  });
});

describe("an exception", () => {
  const exceptions = { [NEW]: { people: 1, why: "a reason" } };
  it("covers the queries it names, and no more", () => {
    expect(compareDirect({ [NEW]: { people: [3] } }, exceptions)).toEqual([]);
    expect(compareDirect({ [NEW]: { people: [3, 9] } }, exceptions)[0]).toContain(`${NEW}:3,9: queries people, 2 times`);
    expect(compareDirect({ [NEW]: { people: [3], team_members: [9] } }, exceptions)).toEqual([`${NEW}:9: queries team_members`]);
  });
  it("fails when the file no longer makes the query, except in the fork", () => {
    expect(compareDirect({}, exceptions)[0]).toMatch(/Stale/);
    expect(compareDirect({}, exceptions, { fork: true })).toEqual([]);
  });
  it("lets the real command pass a file it names", () => {
    const [file] = Object.entries(EXCEPTIONS).find(([, allowed]) => allowed.people === 1) ?? [];
    if (!file) return;
    const query = 'export const read = () => db.from("people").select("id");\n';
    expect(run(fixture({ [file]: query })).status).toBe(0);
    expect(run(fixture({ [file]: query + query.replace("read", "again") })).status).toBe(1);
  });
});

describe("a select that reaches a table through another one", () => {
  it.each([
    ["by its name", 'db.from("deals").select("id, people(full_name)");', { people: 1 }],
    ["with an alias and a key", 'db.from("deals").select("owner:people!owner_id(full_name)");', { people: 1 }],
    ["with two hints, over several lines", "db.from(`deals`).select(`\n  id,\n  owner:people!owner_id!inner (\n    full_name\n  )`);", { people: 1 }],
    ["with columns held in a constant", "db.from(`deals`).select(`id, people!owner_id(${NAMES}), team_members!lead_id(id)`);", { people: 1, team_members: 1 }],
    ["with a hint chosen in place", 'const s = `id, people!owner_id${all ? "" : "!inner"}(id)`;', { people: 1 }],
    ["one inside the other", 'db.from("time_off").select("team_members!team_member_id(people!person_id(email))");', { people: 1, team_members: 1 }],
    ["spread into the row", 'db.from("deals").select("id, ...people!owner_id(full_name)");', { people: 1 }],
    ["in a constant another file uses", 'export const MEMBER = "member:team_members!team_member_id(id)";', { team_members: 1 }],
    ["passed to a helper", 'portalRead(actor, "portal_members", "role, people:people!person_id(id)");', { people: 1 }],
  ])("is counted when it is spelled %s", (_what, source, counts) => {
    expect(embedsIn(source)).toEqual(counts);
    expect(directIn(source)).toEqual([]);
  });

  it("is counted when it names the column that refers to the table, or the foreign key", () => {
    const types = `foreignKeyName: "deals_owner_id_fkey"\n columns: ["owner_id"]\n isOneToOne: false\n referencedRelation: "people"\n`;
    const source = 'db.from("deals").select("owner:owner_id(full_name), again:deals_owner_id_fkey(full_name), stage_id(name)");';
    expect(embedsIn(source, { [TYPES_FILE]: types })).toEqual({ people: 2 });
  });

  it("fails the command when it is new, in a new file or beside a listed one", () => {
    const fresh = run(fixture({ [NEW]: EMBED }, {}));
    expect(fresh.status).toBe(1);
    expect(fresh.stderr).toContain(`${NEW}:1: 1 select(s) reach people through another table`);
    expect(run(fixture({ [NEW]: EMBED }, { [NEW]: { people: 1 } })).status).toBe(0);
    expect(run(fixture({ [NEW]: EMBED + EMBED.replace("read", "again") }, { [NEW]: { people: 1 } })).status).toBe(1);
  });
});

describe("the list only shrinks", () => {
  const found = { [NEW]: { people: [1] } };
  const listed = { [NEW]: { people: 1 } };
  it("fails on an entry that is no longer true, except in the fork", () => {
    const res = run(fixture({ [NEW]: "export {};\n" }, listed));
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/Stale/);
    expect(compareEmbeds({}, listed, { fork: true })).toEqual([]);
    expect(compareEmbeds(found, {}, { fork: true })).toHaveLength(1);
  });
  it("fails on an entry above main's, unless the file was renamed", () => {
    expect(compareEmbeds(found, listed, { onMain: {} })[0]).toMatch(/above the list on main/);
    expect(compareEmbeds(found, listed, { onMain: listed })).toEqual([]);
    const old = "entities/crm/lib/old.ts";
    expect(compareEmbeds(found, listed, { onMain: { [old]: { people: 1 } }, renamedFrom: { [NEW]: old } })).toEqual([]);
    const both = { ...listed, [old]: { people: 1 } };
    expect(compareEmbeds({ ...found, [old]: { people: [1] } }, both, { onMain: { [old]: { people: 1 } }, renamedFrom: { [NEW]: old } })).toHaveLength(1);
  });
  /** A tree whose main holds one listed file, with `git` to change it from there. */
  function listedOnMain(old) {
    const root = fixture({ [old]: EMBED }, { [old]: { people: 1 } });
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
    return { root, git };
  }
  it("fails the command when a new select is written onto the list by hand", () => {
    const old = "entities/crm/lib/old.ts";
    const { root } = listedOnMain(old);
    expect(run(root).status).toBe(0);

    fs.writeFileSync(path.join(root, NEW), EMBED);
    fs.writeFileSync(path.join(root, BASELINE_FILE), JSON.stringify({ [NEW]: { people: 1 }, [old]: { people: 1 } }));
    const res = run(root);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`${NEW}: listed for 1 of people, above the list on main`);
  });
  it("lets the command follow a renamed file, whose entry the list on main has under its old name", () => {
    const old = "entities/crm/lib/old.ts";
    const { root, git } = listedOnMain(old);
    git("mv", old, NEW);
    fs.writeFileSync(path.join(root, BASELINE_FILE), JSON.stringify({ [NEW]: { people: 1 } }));
    const res = run(root);
    expect(res.status, res.stderr).toBe(0);
  });
  it("records a fall, follows a rename, and refuses to write a rise", () => {
    const fell = fixture({ [NEW]: EMBED }, { [NEW]: { people: 2, team_members: 1 } });
    expect(run(fell, "--write-baseline").status).toBe(0);
    expect(loadBaseline(fell)).toEqual(listed);

    const old = "entities/crm/lib/old.ts";
    const renamed = fixture({ [NEW]: EMBED }, { [old]: { people: 1 } });
    expect(writeBaseline(renamed, { [NEW]: old }).written).toBe(true);
    expect(loadBaseline(renamed)).toEqual(listed);

    const rose = fixture({ [NEW]: EMBED }, {});
    expect(run(rose, "--write-baseline").status).toBe(1);
    expect(loadBaseline(rose)).toEqual({});
  });
});

describe("telling code from strings and comments", () => {
  it("keeps every character of the code where it was", () => {
    const source = 'a(); // one\nb("x // y"); /* two\n three */ c(`p ${d("q")} r`);\n';
    const { code, strings } = lex(source);
    expect(code).toHaveLength(source.length);
    expect(code.split("\n")).toHaveLength(source.split("\n").length);
    expect(code).not.toMatch(/one|two|three/);
    expect(strings.map((s) => s.text)).toEqual(["x // y", "q", "p \u0001 r"]);
  });
});

describe("the owner's files and the exceptions", () => {
  it("each exists and says why it may query", () => {
    const reasons = [...Object.entries(OWNER), ...Object.entries(EXCEPTIONS).map(([file, { why }]) => [file, why])];
    for (const [file, why] of reasons) {
      if (expectedHere(ROOT, file)) expect(fs.existsSync(path.join(ROOT, file)), file).toBe(true);
      expect(why.trim().length, file).toBeGreaterThan(20);
    }
  });
  // Four files take the table's name from their caller, and are excused because
  // a list in the file names the tables it can be. The check counts the query and
  // cannot read the list, so a table added to one would open it to every caller
  // with the reason still standing there.
  it("each list of tables that an exception rests on still leaves both tables out", () => {
    const both = ["people", "team_members"];
    const lists = {
      // people is on the portal's list, limited to the visitor's own row.
      "entities/portal/lib/data.ts": [/const SCOPE_ALLOWLIST\b[\s\S]*?\n\};/, ["team_members"]],
      "entities/team/lib/data.ts": [/type ScopedTable =[^;]*;[\s\S]*?const SCOPE_ALLOWLIST\b[\s\S]*?\n\};/, both],
      "entities/boards/lib/mutation.ts": [/type BoardRowTable =[^;]*;/, both],
      "entities/coaching/lib/data/coach-edits.ts": [/\btable: "[^,;)]*/, both],
    };
    expect(Object.keys(EXCEPTIONS).filter((file) => EXCEPTIONS[file][UNKNOWN]).sort()).toEqual(Object.keys(lists).sort());
    for (const [file, [where, left]] of Object.entries(lists)) {
      if (!expectedHere(ROOT, file)) continue;
      const list = where.exec(lex(fs.readFileSync(path.join(ROOT, file), "utf8")).code)?.[0];
      expect(list, `${file}: the list its exception in check-people-reads.mjs names was not found`).toBeTruthy();
      for (const table of left) {
        expect(list, `${file}: its list now holds ${table}, so its exception in check-people-reads.mjs is no longer true`).not.toMatch(new RegExp(`\\b${table}\\b`));
      }
    }
  });
  // An owner file is not counted, so one that stopped querying would stay
  // allowed to start again without anybody deciding it.
  it("each owner file still queries one of the tables", () => {
    for (const file of Object.keys(OWNER)) {
      if (!expectedHere(ROOT, file)) continue;
      expect(lex(fs.readFileSync(path.join(ROOT, file), "utf8")).code, file).toMatch(/\.\s*from\(\s*["'](?:people|team_members)["']/);
    }
  });
});
