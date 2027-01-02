// What a module needs from the checkout it is copied into, beyond its own
// folder (I2.331.1). scripts/copy-module.mjs asks this before it writes.
//
// - Shared code: every file outside the module that it imports. One that is
//   missing stops the copy, and so does one that no longer has, or does not yet
//   have, a name the module imports. One whose text differs is only reported,
//   because each checkout keeps its own version of the kernel.
// - Packages: one that is installed where the module is written and not here.
// - Tables: those entities.manifest.json gives the module and those its code
//   names. They are compared through each side's generated types and not by
//   migration name, because a client's tables may have arrived in an upgrade
//   file under a name of its own.
// - Migrations: every one that names the module's tables or permissions, so a
//   person can carry the change over. None is ever copied: each checkout has its
//   own order and its own rules for changing a database.
//
// What the source tree does not know either (a word in a test that looks like
// an import) is not a need, so the source decides what counts.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { filesUnder } from "./check-client-data.mjs";
import { importSpecifiers, stripComments } from "./check-entity-imports.mjs";

export const TYPES_FILE = "kernel/data/supabase/database.types.ts";
const SCHEMA = "company_os";
const CODE = /\.(?:ts|tsx|js|jsx|mjs)$/;
const TEST = /\.test\.[a-z]+$/;

const readText = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const isFile = (root, rel) => fs.statSync(path.join(root, rel), { throwIfNoEntry: false })?.isFile() ?? false;
const readJson = (root, rel) => (isFile(root, rel) ? JSON.parse(readText(root, rel)) : {});
const names = (text, word) => new RegExp(`(?<!\\w)${word.replace(/[.]/g, "\\.")}(?!\\w)`).test(text);

/** A file's hash with line endings levelled, so a checkout that turns LF into CRLF is not a change. */
export function hashOf(buffer) {
  return createHash("sha256").update(buffer.toString("latin1").replace(/\r\n/g, "\n"), "latin1").digest("hex");
}

/** The file in this tree that an import names, or null when it is a package or not here. */
function resolveFile(root, spec, importer) {
  if (!/^(?:@\/|\.\.?\/)/.test(spec)) return null;
  const base = spec.startsWith("@/") ? spec.slice(2) : path.posix.join(path.posix.dirname(importer), spec);
  return ["", ".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.tsx"].map((end) => base + end).find((rel) => isFile(root, rel)) ?? null;
}

const listed = (braces) => braces.split(",").map((item) => item.trim().replace(/^type\s+/, "").split(/\s+as\s+/)).filter(([first]) => first);

/** The names a file takes from each import: Map of specifier to names. A namespace import takes none that can be listed. */
function importedNames(source) {
  const out = new Map();
  for (const m of source.matchAll(/\b(?:import|export)\s+(?:type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}\s*)?from\s*["']([^"']+)["']/g)) {
    const taken = out.get(m[3]) ?? [];
    if (m[1]) taken.push("default");
    for (const [name] of listed(m[2] ?? "")) taken.push(name);
    out.set(m[3], taken);
  }
  return out;
}

/** The names a file exports, following `export *`. `open` means a part of them could not be read. */
function exportedNames(root, rel, seen = new Set()) {
  const found = new Set();
  let open = false;
  seen.add(rel);
  const source = stripComments(readText(root, rel));
  for (const m of source.matchAll(/\bexport\s+(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:const\s+enum|function\s*\*?|const|let|var|class|type|interface|enum)\s+([\w$]+)/g)) found.add(m[1]);
  for (const m of source.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)) for (const item of listed(m[1])) found.add(item.at(-1));
  for (const m of source.matchAll(/\bexport\s*\*\s*as\s+([\w$]+)/g)) found.add(m[1]);
  if (/\bexport\s+default\b/.test(source)) found.add("default");
  for (const m of source.matchAll(/\bexport\s*\*\s*from\s*["']([^"']+)["']/g)) {
    const next = resolveFile(root, m[1], rel);
    if (next === null) open = true;
    else if (!seen.has(next)) {
      const inner = exportedNames(root, next, seen);
      for (const name of inner.found) found.add(name);
      open ||= inner.open;
    }
  }
  return { found, open };
}

/**
 * Every file outside `dir` that the module's files import, and every one that a
 * file the copy would bring imports in turn. `state` is "same", "differs" or
 * "missing"; `lacks` lists the names that are imported and not exported here.
 */
function sharedFiles(sourceRoot, targetRoot, dir, files, brought) {
  const found = new Map();
  const queue = [...files];
  for (const file of queue) {
    if (!CODE.test(file)) continue;
    const source = readText(sourceRoot, file);
    const taken = importedNames(stripComments(source));
    for (const spec of new Set(importSpecifiers(source))) {
      const rel = resolveFile(sourceRoot, spec, file);
      if (rel === null || rel.startsWith(`${dir}/`)) continue;
      if (!found.has(rel)) {
        const here = resolveFile(targetRoot, spec, file);
        const same = here !== null && hashOf(fs.readFileSync(path.join(sourceRoot, rel))) === hashOf(fs.readFileSync(path.join(targetRoot, here)));
        found.set(rel, { path: rel, here, state: here === null ? "missing" : same ? "same" : "differs", by: file, taken: new Set() });
        if (here === null || brought.has(rel)) queue.push(rel);
      }
      for (const name of taken.get(spec) ?? []) found.get(rel).taken.add(name);
    }
  }
  return [...found.values()]
    .map(({ here, taken, ...file }) => {
      if (file.state !== "differs" || !CODE.test(file.path)) return { ...file, lacks: [] };
      const there = exportedNames(sourceRoot, file.path);
      const now = exportedNames(targetRoot, here);
      return { ...file, lacks: now.open ? [] : [...taken].filter((name) => there.found.has(name) && !now.found.has(name)).sort() };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** Packages the files import that the source installs and the target does not. */
function missingPackages(sourceRoot, targetRoot, files) {
  const installed = (root) => {
    const { dependencies = {}, devDependencies = {} } = readJson(root, "package.json");
    return new Set([...Object.keys(dependencies), ...Object.keys(devDependencies)]);
  };
  const [there, here] = [installed(sourceRoot), installed(targetRoot)];
  const used = files.filter((f) => CODE.test(f)).flatMap((f) => importSpecifiers(readText(sourceRoot, f)));
  const packages = new Set(used.map((spec) => spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/")));
  return [...packages].filter((name) => there.has(name) && !here.has(name)).sort();
}

/**
 * The tables, views and functions in a tree's generated types: Map of name to
 * its columns (none for a function). Null when the tree has no such file. The
 * generator writes one name a line at a fixed indent, which is what this reads.
 */
export function generatedTables(root) {
  if (!isFile(root, TYPES_FILE)) return null;
  const out = new Map();
  let schema = "";
  let section = "";
  let table = "";
  let inRow = false;
  for (const line of readText(root, TYPES_FILE).split(/\r?\n/)) {
    const [, indent, name] = line.match(/^( +)(\w+)\??:/) ?? [];
    if (line === "        }") inRow = false;
    if (!name) continue;
    if (indent.length === 2) schema = name;
    else if (indent.length === 4) section = name;
    else if (schema !== SCHEMA || !["Tables", "Views", "Functions"].includes(section)) continue;
    else if (indent.length === 6) {
      table = name;
      out.set(table, new Set());
    }
    else if (indent.length === 8) inRow = name === "Row";
    else if (indent.length === 10 && inRow) out.get(table).add(name);
  }
  return out;
}

/** Every SQL file under supabase/, without its comments. */
function sqlFiles(root) {
  return (filesUnder(root, "supabase") ?? []).filter((f) => f.endsWith(".sql")).map((file) => ({ file, sql: readText(root, file).replace(/--.*$/gm, "") }));
}

/**
 * What the module in `dir` needs from the target tree.
 *
 * `files` are the module's files that travel, `recorded` the shared files an
 * earlier copy of it brought, `copied` the folders that are copies there, and
 * `withShared` whether missing shared files come too. Anything in `problems`
 * must stop the copy; `bring` lists the shared files to write.
 */
export function moduleNeeds(sourceRoot, targetRoot, dir, files, { recorded = [], copied = [], withShared = false } = {}) {
  const problems = [];
  const notes = [];
  const copyHolding = (rel) => copied.find((c) => rel.startsWith(`${c}/`));

  const brought = new Set(recorded.filter((rel) => !copyHolding(rel)));
  const shared = sharedFiles(sourceRoot, targetRoot, dir, files, brought);
  const bring = [];
  for (const { path: rel, state, by, lacks } of shared) {
    const holder = copyHolding(rel);
    const absent = state === "missing" ? "missing here" : lacks.length > 0 ? `does not export ${lacks.join(", ")} here` : null;
    if (brought.has(rel)) bring.push(rel);
    else if (absent === null) continue;
    else if (holder) problems.push(`${rel}: ${absent}, and ${by} imports it. It is part of a copy: copy ${holder} again first.`);
    else if (rel.startsWith("entities/")) problems.push(`${rel}: ${absent}, and ${by} imports it. It belongs to another module, which has to be brought up to date first.`);
    else if (rel === TYPES_FILE) problems.push(`${rel}: ${absent}. It describes this side's own database, so generate it here.`);
    else if (state !== "missing") problems.push(`${rel}: ${absent}, and ${by} imports it. Bring that file up to date first.`);
    else if (withShared) bring.push(rel);
    else problems.push(`${rel}: missing here, and ${by} imports it. --with-shared copies it too.`);
  }

  const travelling = [...files, ...bring];
  for (const name of missingPackages(sourceRoot, targetRoot, travelling)) problems.push(`package ${name}: not in package.json here, and the module imports it.`);

  // Comments are left out: a column that is only talked about is not read.
  const code = travelling.filter((f) => CODE.test(f) && !TEST.test(f)).map((f) => stripComments(readText(sourceRoot, f))).join("\n");
  const owned = readJson(sourceRoot, "entities.manifest.json").entities?.[dir.replace(/^entities\//, "")]?.tables ?? [];
  const there = generatedTables(sourceRoot) ?? new Map();
  const here = generatedTables(targetRoot) ?? new Map();
  const migrations = sqlFiles(sourceRoot).filter((m) => m.file.startsWith("supabase/migrations/"));
  const from = (...words) => {
    const hits = migrations.filter((m) => words.every((w) => names(m.sql, w))).map((m) => path.posix.basename(m.file));
    return hits.length > 0 ? ` Named in ${hits.join(", ")}.` : "";
  };
  const used = new Set([...owned, ...[...code.matchAll(/\.(?:from|rpc)\(\s*["'`](\w+)["'`]/g)].map((m) => m[1])]);
  const missingTables = [];
  for (const table of [...used].sort()) {
    if (!there.has(table)) {
      if (owned.includes(table)) notes.push(`table ${table}: not in ${TYPES_FILE} where the module is written, so it was not checked.`);
      continue;
    }
    if (!here.has(table)) {
      missingTables.push(table);
      problems.push(`table ${table}: missing here, by ${TYPES_FILE}.${from(table)}`);
      continue;
    }
    for (const column of there.get(table)) {
      if (here.get(table).has(column)) continue;
      const read = names(code, column);
      const line = `column ${table}.${column}: missing here, by ${TYPES_FILE}.`;
      // A word such as `status` proves nothing about a table the module only
      // borrows, so there the type check decides and this only points.
      if (owned.includes(table) && read) problems.push(line + from(table, column));
      else if (owned.includes(table)) notes.push(`${line} The module's code does not name it.${from(table, column)}`);
      else if (read) notes.push(`${line} The module reads this table and its code has that word.`);
    }
  }

  const sqlHere = sqlFiles(targetRoot);
  const declared = isFile(sourceRoot, `${dir}/permissions.ts`) ? stripComments(readText(sourceRoot, `${dir}/permissions.ts`)) : "";
  const permissions = [...new Set([...declared.matchAll(/^\s*"([a-z][\w-]*(?:\.[\w-]+)+)"\s*:/gm)].map((m) => m[1]))];
  for (const permission of permissions) {
    if (!sqlHere.some((m) => names(m.sql, permission))) notes.push(`permission ${permission}: no SQL file here gives it to a role, so its pages may refuse everyone.${from(permission)}`);
  }

  const filesHere = new Set(sqlHere.map((m) => path.posix.basename(m.file)));
  const about = [...owned, ...missingTables, ...permissions];
  return {
    problems,
    notes,
    shared,
    bring,
    migrations: migrations
      .filter((m) => about.some((word) => names(m.sql, word)))
      .map((m) => ({ file: m.file, here: filesHere.has(path.posix.basename(m.file)) })),
  };
}
