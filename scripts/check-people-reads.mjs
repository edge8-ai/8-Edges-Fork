#!/usr/bin/env node
// `people` and `team_members` are queried by the kernel alone (I2.335.7).
//
// The two tables hold names beside home addresses, emergency contacts, consent
// and why somebody left. The named reads in kernel/data/people*.ts and
// kernel/data/team-members*.ts each answer with one fixed column list, so what
// a screen can show of a person is decided there. A query spelled anywhere else
// picks its own columns, which is what those reads replaced.
//
// The rules, each with a "fires" test in check-people-reads.test.mjs (ADR 0033):
// 1. A file that starts a query on either table, a read or a write, and is
//    neither in OWNER nor in EXCEPTIONS below, fails. An exception covers the
//    number of queries it names and no more, and fails when there are fewer.
// 2. A query whose table cannot be worked out from the source fails the same
//    way, because it may be either table.
// 3. A select that reaches either table through another one, such as
//    `person:people!person_id(full_name)`, is counted per file in
//    scripts/people-reads-baseline.json. A count above its entry fails, and so
//    does a count below it until --write-baseline records the fall.
// 4. An entry above the one main had when the branch left it fails, so the
//    list only shrinks. A renamed file keeps its entry. Where origin/main
//    cannot be read, or has no list yet, this rule is silent.
//
// 5. A write of either table through kernel/identity/writes.ts that reads the
//    row back fails unless it asks for "id" alone. The writer hands back an open
//    query, so a `.select(...)` anywhere on the chain after it would otherwise
//    pick any column. What was just written is known already; anything else is a
//    named read.
//
// What counts as starting a query: `.from(...)` or `["from"](...)` on anything
// but the standard library and storage, so the client's name does not matter.
// The table may be a string in any quotes, a constant, a constant imported from
// another file, or a member of a constant object. Any other expression is one
// the check cannot work out, and so is a name that is also a parameter, a loop's
// own or taken out of an object or a list anywhere in the file. Comments and the text of strings are not code.
//
// What counts as reaching through another table: a string that names the table,
// one of its foreign keys, or a column that refers to it, where a select list
// can hold a table, with a list of columns after it. It is counted in the file
// that spells it, wherever the string goes from there.
//
// Blind spots, not rules: the columns of a listed select. The list holds how
// many there are in a file and not what they ask for, so one can gain a column,
// or give its place to another, and pass. Nor does the check see a view that shows people's columns (people_with_deals,
// team_directory, current_team_members), a database function, a request to the
// database's web address made by hand, `from` taken off the client and called
// alone, or a select list put together so that the table and its bracket are
// in different strings. Rule 5 follows the one chain that starts at the writer,
// so it does not see a write that is kept in a variable, put in brackets or
// handed back by a function and given its select afterwards, nor a writer that
// a constant renames. Only app/, entities/ and kernel/ are read, so scripts/
// and supabase/functions/ are not. Tests are skipped.
//
// In the public fork some files are gone, so there a fall does not fail.
//
//   node scripts/check-people-reads.mjs                    check
//   node scripts/check-people-reads.mjs --write-baseline   record a fall
//   node scripts/check-people-reads.mjs --root <dir> ...   another tree
//
// Deliberately dependency-free (Node built-ins only), like the other gates.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baselineOnMain, renamesSinceMain } from "./check-access-may.mjs";
import { NOT_A_QUERY } from "./check-direct-queries.mjs";
import { resolveSpecifier } from "./check-entity-imports.mjs";
import { listSourceFiles, TYPES_FILE } from "./check-table-ownership.mjs";
import { isForkTree } from "./fork-tree.mjs";
import { lex } from "./lex-source.mjs";

export const BASELINE_FILE = "scripts/people-reads-baseline.json";
const TABLES = ["people", "team_members"];
const UNKNOWN = "a table it cannot work out";
const NAME_THE_TABLE = "Write the table's name in the call, or hold it in a constant whose name no parameter in the file has";

/** The kernel files that may query the two tables, each with its reason. Any other kernel file is refused like an entity's. */
export const OWNER = {
  "kernel/data/people.ts": "The named reads of people by id.",
  "kernel/data/people-lists.ts": "The named lists and searches of people.",
  "kernel/data/team-members.ts": "The named reads of team members by id and by person.",
  "kernel/data/team-members-lists.ts": "The named lists of team members.",
  "kernel/identity/person-by-email.ts": "The one lookup of people by address, which answers with ids and addresses only.",
  "kernel/identity/team-people.ts": "The older named reads of the current team.",
  "kernel/identity/lists.ts": "One page of team member ids and the count beside it, with fixed columns.",
  "kernel/identity/writes.ts": "The one writer of both tables.",
  "kernel/identity/access-of-person.ts": "It decides what somebody may do, on every request.",
  "kernel/identity/portal-auth.ts": "It works out who a portal visitor is, in one request to the database.",
  "kernel/identity/team-auth.ts": "It works out who a team member is, in one request to the database.",
  "kernel/identity/display-name.ts": "It greets the person signed in, found by their sign-in.",
  "kernel/identity/home-people.ts": "The home page's people, read together with their department and title.",
  "kernel/identity/leaver.ts": "Whether somebody has left, asked by person.",
  "kernel/identity/manager.ts": "Who somebody's manager is.",
  "kernel/identity/org-tree.ts": "Who reports to whom, for what a manager may see.",
  "kernel/audit/history-read.ts": "The names beside the entries of a record's history.",
  "kernel/data/company-os.ts": "It saves somebody who filled in a public form, and reads back their id and LinkedIn address.",
  "kernel/messaging/dm-preference.ts": "Whether somebody has turned direct messages off.",
  "kernel/messaging/office-list.ts": "Whom the office messages go to.",
};

/** The files outside the owner that may query, how many times, and why. */
export const EXCEPTIONS = {
  "entities/crm/routes/admin/(dashboard)/revenue/leads/actions.ts": {
    people: 1,
    why: "To move: it reads a lead's name together with their companies. Contacts answers those with the main company first and with more columns, so the move can change which company the new deal is filed under.",
  },
  "entities/onboarding/routes/admin/(dashboard)/talent/onboarding/actions.ts": {
    people: 1,
    why: "To move: it goes from the admin's address to their team member id in one query. The two named reads that replace it also answer with the person's id.",
  },
  "entities/portal/lib/data.ts": {
    [UNKNOWN]: 2,
    why: "The portal's limited path. Its own list names the tables it reads; people is one, limited to the visitor's own row.",
  },
  "entities/team/lib/data.ts": {
    [UNKNOWN]: 1,
    why: "The team area's limited path. Its own list names the tables it reads, and neither table is on it.",
  },
  "entities/boards/lib/mutation.ts": {
    [UNKNOWN]: 1,
    why: "It finds the board of a row in one of four board tables, which its type names.",
  },
  "entities/coaching/lib/data/coach-edits.ts": {
    [UNKNOWN]: 1,
    why: "It checks whose goal or coaching priority a row is. Its type names those two tables.",
  },
};

/** The types a call may name before its bracket, which may hold one more pair of angle brackets. */
const TYPE_ARGUMENTS = "(?:<(?:[^<>()]|<[^<>()]*>)*>)?";
const FROM = new RegExp(`(?:\\.\\s*from|\\[\\s*(["'\`])from\\1\\s*\\])\\s*!?\\s*(?:\\?\\.\\s*)?${TYPE_ARGUMENTS}\\s*\\(`, "g");
const LITERAL = /^(["'`])([^"'`\\]*)\1$/;

/** The kernel's writers of the two tables, by name. People and TeamMembers say which. */
export const WRITER = /\b(?:insert|update|upsert|delete)(People|TeamMembers)\b/g;
const WRITER_TABLE = { People: "people", TeamMembers: "team_members" };
/** What can stand between a call and the next one on its chain, up to the bracket that opens it. */
const NEXT_CALL = new RegExp(`\\s*!?\\s*(?:\\??\\.\\s*([\\w$]+)|(?:\\?\\.\\s*)?\\[\\s*(["'\`])([\\w$]+)\\2\\s*\\])\\s*!?\\s*(?:\\?\\.\\s*)?${TYPE_ARGUMENTS}\\s*\\(`, "y");
const CALL = new RegExp(`\\s*${TYPE_ARGUMENTS}\\s*\\(`, "y");

/** Where the call whose opening bracket ends at `start` is over. */
function callEnd(code, isText, start) {
  let depth = 1;
  for (let i = start; i < code.length; i++) {
    if (isText[i]) continue;
    if ("([{".includes(code[i])) depth++;
    else if (")]}".includes(code[i]) && --depth === 0) return i + 1;
  }
  return code.length;
}

/** Each call on the chain that goes on from `at`, as { name, start }, where its arguments start. */
function* callsAfter(code, isText, at) {
  for (;;) {
    NEXT_CALL.lastIndex = at;
    const m = NEXT_CALL.exec(code);
    if (!m) return;
    const start = at + m[0].length;
    yield { name: m[1] ?? m[3], start };
    at = callEnd(code, isText, start);
  }
}

/** Every place that calls a writer of the two tables, under its own name or one it was imported as: { table, start }. */
function* writes(code, isText) {
  const calledAs = new Map();
  for (const m of code.matchAll(WRITER)) {
    if (isText[m.index]) continue;
    calledAs.set(m[0], WRITER_TABLE[m[1]]);
    const as = /^\s+as\s+([\w$]+)/.exec(code.slice(m.index + m[0].length));
    if (as) calledAs.set(as[1], WRITER_TABLE[m[1]]);
  }
  for (const [name, table] of calledAs) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`, "g"))) {
      if (isText[m.index]) continue;
      CALL.lastIndex = m.index + name.length;
      const open = CALL.exec(code);
      if (open) yield { table, start: CALL.lastIndex };
    }
  }
}

/** The text of the first argument of the call whose opening bracket ends at `start`. */
function firstArgument(code, isText, start) {
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    if (isText[i]) continue;
    if ("([{".includes(code[i])) depth++;
    else if (depth === 0 && ",)".includes(code[i])) return code.slice(start, i);
    else if (")]}".includes(code[i])) depth--;
  }
  return code.slice(start);
}

/** The parts of a list, split at the commas that are in no bracket of their own. */
function partsOf(list) {
  const parts = [""];
  let depth = 0;
  for (const c of list) {
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (c === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts;
}

const CLOSES = { ")": "(", "]": "[", "}": "{" };
// A name a pattern such as `{ a, b: c, ...rest }` gives out: one that is not the key of another.
const IN_PATTERN = /(?<=[{[,:]\s*|\.\.\.\s*)([\w$]+)(?=\s*[,}\]=])/g;
const PATTERN = /^\s*(?:\.\.\.\s*)?(?=[{[])/;

/**
 * Every name in a file that a caller or a row can fill: a parameter, a name
 * taken out of an object or a list, a loop's own, or one declared with let. A
 * constant of the same name elsewhere in the file says nothing about it, and
 * this check does not work out which of the two a line means.
 */
function filledNames({ code, isText }) {
  const bare = Array.from(code, (c, i) => (isText[i] ? " " : c)).join("");
  const names = new Set();
  const addPattern = (pattern) => {
    for (const m of pattern.matchAll(IN_PATTERN)) names.add(m[1]);
  };
  for (const m of bare.matchAll(/(?<![\w$.])([\w$]+)\s*=>/g)) names.add(m[1]);
  for (const m of bare.matchAll(/\b(?:let|var)\s+([\w$]+)|\bconst\s+([\w$]+)\s+(?:of|in)\b/g)) names.add(m[1] ?? m[2]);

  const open = [];
  for (let i = 0; i < bare.length; i++) {
    if (bare[i] === "\\") i++;
    else if ("([{".includes(bare[i])) open.push(i);
    else if (bare[i] in CLOSES) {
      // A bracket in a regular expression has no partner, so one that does not
      // match is dropped rather than paired with the wrong one.
      while (open.length > 0 && bare[open.at(-1)] !== CLOSES[bare[i]]) open.pop();
      if (open.length === 0) continue;
      const at = open.pop();
      const before = bare.slice(Math.max(0, at - 120), at);
      if (bare[i] !== ")") {
        if (/\b(?:const|let|var)\s+$/.test(before)) addPattern(bare.slice(at, i + 1));
        continue;
      }
      const after = bare.slice(i + 1, i + 200);
      const isParameters =
        /\bfunction\b[\s*]*[\w$]*\s*(?:<[^()]*>)?\s*$/.test(before) ||
        /^\s*(?::[^;{}()?]*)?=>/.test(after) ||
        (/^\s*\{/.test(after) && !/\b(?:if|for|while|switch|with|await)\s*$/.test(before));
      for (const part of partsOf(bare.slice(at + 1, i))) {
        if (PATTERN.test(part)) {
          const from = part.search(/[{[]/);
          const end = callEnd(part, [], from + 1);
          if (isParameters || /^\s*\??\s*:/.test(part.slice(end))) addPattern(part.slice(from, end));
          continue;
        }
        // Only a parameter has a type after its name here, so that says enough
        // for a function whose shape is not recognised above.
        const named = /^\s*(?:(?:public|private|protected|readonly)\s+)*(?:\.\.\.\s*)?([\w$]+)\s*(\??\s*:|=(?!=)|$)/.exec(part);
        if (named && (isParameters || named[2].endsWith(":"))) names.add(named[1]);
      }
    }
  }
  return names;
}

/** Reads each file once, and says what a name in it stands for. */
function reader(root) {
  const files = listSourceFiles(root);
  const known = new Set(files);
  const lexed = new Map();
  const filled = new Map();
  const get = (file) => {
    if (!lexed.has(file)) lexed.set(file, lex(fs.readFileSync(path.join(root, file), "utf8")));
    return lexed.get(file);
  };
  const isFilled = (name, file) => {
    if (!filled.has(file)) filled.set(file, filledNames(get(file)));
    return filled.get(file).has(name);
  };
  const fileOf = (spec, from) => {
    const target = resolveSpecifier(spec, from);
    return target && [".ts", ".tsx", ".js", ".mjs", ".jsx", "/index.ts", "/index.tsx"].map((end) => target + end).find((file) => known.has(file));
  };

  /** The string an expression stands for, or null when the source does not settle it. */
  function stringOf(expression, file, seen = new Set()) {
    const text = expression.trim().replace(/\s+as\s+const$/, "").replace(/^\(([\s\S]*)\)$/, "$1").trim();
    const literal = LITERAL.exec(text);
    if (literal) return literal[1] === "`" && literal[2].includes("${") ? null : literal[2].trim();
    const [, name, dotted, , quoted] = /^([\w$]+)(?:\s*\.\s*([\w$]+)|\s*\[\s*(["'`])([\w$]+)\3\s*\])?$/.exec(text) ?? [];
    const key = `${file} ${text}`;
    if (!name || seen.has(key)) return null;
    seen.add(key);
    if (isFilled(name, file)) return null;
    const { code } = get(file);
    const id = name.replaceAll("$", "\\$");
    const declared = [...code.matchAll(new RegExp(`\\b(const|let|var)\\s+${id}\\s*(?::[^=;]+)?=\\s*(\\{[^}]*\\}|[^;\\n]+)`, "g"))];
    if (declared.length === 1 && declared[0][1] === "const") {
      const member = dotted ?? quoted;
      if (!member) return stringOf(declared[0][2].replace(/,\s*$/, ""), file, seen);
      const value = new RegExp(`[{,\\s"'\`]${member.replaceAll("$", "\\$")}["'\`]?\\s*:\\s*([^,}]+)`).exec(declared[0][2]);
      return value && stringOf(value[1], file, seen);
    }
    if (declared.length > 0) return null;
    for (const m of code.matchAll(/\b(?:import|export)\s*\{([^}]*)\}\s*from\s*(["'])([^"']+)\2/g)) {
      const part = m[1].split(",").map((p) => p.trim().split(/\s+as\s+/)).find((p) => (p[1] ?? p[0]) === name);
      const next = part && fileOf(m[3], file);
      if (next) return stringOf(text.replace(name, part[0]), next, seen);
    }
    return null;
  }
  return { files, get, stringOf };
}

/** Each name a select list can reach one of the tables by: the table, a foreign key to it, or the column that holds one. */
function namesInSelects(root) {
  const names = new Map(TABLES.map((table) => [table, table]));
  const file = path.join(root, TYPES_FILE);
  const types = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  for (const [, key, column, table] of types.matchAll(/foreignKeyName: "([^"]+)"\s*columns: \["(\w+)"\]\s*isOneToOne: \w+\s*referencedRelation: "(\w+)"/g)) {
    if (!TABLES.includes(table)) continue;
    for (const name of [key, column]) if (!names.has(name)) names.set(name, table);
  }
  return names;
}

// A name where a select list can hold a table: first, or after a comma, a
// colon, a bracket or the dots of a spread, or straight after another list. It
// looks behind rather than taking the bracket, so a list inside a list counts.
const EMBED = /(?<=(?:^|[,(:.])\s*|\u0001)\b(\w+)(?:\s*!\s*[\w\u0001]+|\u0001)*\s*\(/g;

/**
 * Every query and every reach-through outside the owner, as
 * { direct: { file: { table: [line] } }, embeds: the same }, sorted by file.
 * `readBacks` holds, in the same shape, the writes that read more than the id back.
 */
export function collect(root) {
  const { files, get, stringOf } = reader(root);
  const names = namesInSelects(root);
  const direct = {};
  const embeds = {};
  const readBacks = {};
  for (const file of files) {
    if (file in OWNER) continue;
    const { code, strings, isText } = get(file);
    const note = (where, table, at) => ((where[file] ??= {})[table] ??= []).push(code.slice(0, at).split("\n").length);
    for (const m of code.matchAll(FROM)) {
      if (isText[m.index] || NOT_A_QUERY.test(code.slice(Math.max(0, m.index - 60), m.index).replace(/\?$/, ""))) continue;
      const table = stringOf(firstArgument(code, isText, m.index + m[0].length), file);
      if (table === null) note(direct, UNKNOWN, m.index);
      else if (TABLES.includes(table)) note(direct, table, m.index);
    }
    for (const { table, start } of writes(code, isText)) {
      for (const call of callsAfter(code, isText, callEnd(code, isText, start))) {
        if (call.name === "select" && stringOf(firstArgument(code, isText, call.start), file) !== "id") note(readBacks, table, call.start);
      }
    }
    for (const { at, text } of strings) {
      for (const m of text.matchAll(EMBED)) if (names.has(m[1])) note(embeds, names.get(m[1]), at);
    }
  }
  return { direct, embeds, readBacks };
}

const countsOf = (found) =>
  Object.fromEntries(Object.entries(found).map(([file, tables]) => [file, Object.fromEntries(Object.keys(tables).sort().map((t) => [t, tables[t].length]))]));

/** One line per file and table whose queries are not what EXCEPTIONS says. */
export function compareDirect(direct, exceptions = EXCEPTIONS, { fork = false } = {}) {
  const problems = [];
  for (const file of new Set([...Object.keys(direct), ...Object.keys(exceptions)])) {
    for (const table of [...TABLES, UNKNOWN]) {
      const lines = direct[file]?.[table] ?? [];
      const allowed = exceptions[file]?.[table] ?? 0;
      if (lines.length > allowed) {
        problems.push(`${file}:${lines.join(",")}: queries ${table}${allowed ? `, ${lines.length} times where its exception allows ${allowed}` : ""}${table === UNKNOWN ? `. ${NAME_THE_TABLE}` : ""}`);
      } else if (lines.length < allowed && !fork) {
        problems.push(`${file}: queries ${table} ${lines.length} time(s), and its exception says ${allowed}. Stale: correct EXCEPTIONS`);
      }
    }
  }
  return problems;
}

/** One line per file and table whose writes read more than the id back. Nothing excuses one. */
const listReadBacks = (readBacks) =>
  Object.entries(readBacks).flatMap(([file, tables]) =>
    Object.entries(tables).map(([table, lines]) => `${file}:${lines.join(",")}: a write of ${table} reads back more than the id`),
  );

/** One line per file and table whose reach-through count left the list, or whose entry is above main's. */
export function compareEmbeds(embeds, baseline, { fork = false, onMain = null, renamedFrom = {} } = {}) {
  const problems = [];
  for (const file of new Set([...Object.keys(embeds), ...Object.keys(baseline)])) {
    const was = renamedFrom[file];
    const entryOnMain = onMain?.[file] ?? (was && !(was in baseline) ? onMain?.[was] : undefined);
    for (const table of TABLES) {
      const lines = embeds[file]?.[table] ?? [];
      const listed = baseline[file]?.[table] ?? 0;
      if (lines.length > listed) {
        problems.push(`${file}:${lines.join(",")}: ${lines.length} select(s) reach ${table} through another table, and the list says ${listed}`);
      } else if (lines.length < listed && !fork) {
        problems.push(`${file}: ${lines.length} select(s) reach ${table} through another table, and the list says ${listed}. Stale: record the fall with --write-baseline`);
      }
      if (onMain && listed > (entryOnMain?.[table] ?? 0)) problems.push(`${file}: listed for ${listed} of ${table}, above the list on main, which only shrinks`);
    }
  }
  return problems;
}

export function loadBaseline(root) {
  const file = path.join(root, BASELINE_FILE);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

/** Writes the list down to the tree. Refuses, writing nothing, when a count would rise. */
export function writeBaseline(root, renamedFrom = {}) {
  const { embeds } = collect(root);
  const baseline = loadBaseline(root);
  for (const [file, was] of Object.entries(renamedFrom)) if (!embeds[was]) baseline[file] ??= baseline[was] ?? {};
  const rises = compareEmbeds(embeds, baseline, { fork: true });
  if (rises.length > 0) return { written: false, rises };
  fs.writeFileSync(path.join(root, BASELINE_FILE), `${JSON.stringify(countsOf(embeds), null, 2)}\n`);
  return { written: true, rises };
}

function main() {
  const argv = process.argv.slice(2);
  const rootAt = argv.indexOf("--root");
  const root = rootAt === -1 ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..") : path.resolve(argv[rootAt + 1] ?? ".");
  const why =
    "Read people through kernel/data/people.ts or people-lists.ts, and team members through kernel/data/team-members.ts or team-members-lists.ts; " +
    "write either through kernel/identity/writes.ts, and read back the id alone. See the header of scripts/check-people-reads.mjs.";
  const renamedFrom = renamesSinceMain(root);

  if (argv.includes("--write-baseline")) {
    const { written, rises } = writeBaseline(root, renamedFrom);
    if (!written) {
      for (const line of rises) console.error(line);
      console.error(`\ncheck-people-reads: refusing to write: the list only shrinks. ${why}`);
      process.exit(1);
    }
    console.log(`check-people-reads: wrote ${BASELINE_FILE}.`);
    return;
  }

  const fork = isForkTree(root);
  const { direct, embeds, readBacks } = collect(root);
  // The exceptions are this repository's files. A fixture tree holds none of them.
  const exceptions = Object.fromEntries(Object.entries(EXCEPTIONS).filter(([file]) => rootAt === -1 || fs.existsSync(path.join(root, file))));
  const problems = [
    ...compareDirect(direct, exceptions, { fork }),
    ...listReadBacks(readBacks),
    ...compareEmbeds(embeds, loadBaseline(root), { fork, onMain: baselineOnMain(root, BASELINE_FILE), renamedFrom }),
  ];
  if (problems.length > 0) {
    for (const line of problems) console.error(line);
    console.error(`\ncheck-people-reads: ${problems.length} problem(s). ${why}`);
    process.exit(1);
  }
  const total = (table) => Object.values(embeds).reduce((n, tables) => n + (tables[table]?.length ?? 0), 0);
  console.log(
    `check-people-reads: no query on people or team_members outside the kernel's reads and ${Object.keys(exceptions).length} exception(s); ` +
      `${total("people")} select(s) still reach people through another table, ${total("team_members")} team_members.`,
  );
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
