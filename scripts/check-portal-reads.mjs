#!/usr/bin/env node
// A portal file does not take the full-access database client (I2.332.1).
//
// Portal visitors are people outside the company. entities/portal/lib/data.ts
// is the one path that limits every read to the visitor's own company or their
// own person, and it only protects reads that go through it. The clients in
// kernel/data/supabase.ts skip the database's row rules, so a portal file that
// takes one directly can read any client's rows, and until this gate nothing
// stopped a new one.
//
// The rules, each with a "fires" test in check-portal-reads.test.mjs (ADR 0033):
// 1. A file under entities/portal/ that takes a full-access client, and is
//    neither APPROVED below nor listed in scripts/portal-reads-baseline.json,
//    fails.
// 2. A listed file that no longer takes one, or is gone, fails until its entry
//    is removed with --write-baseline, so a gain is not quietly spent.
// 3. An entry the list on main did not carry when the branch left it fails, so
//    the way past this gate is the limited path and never a new line. A renamed
//    file keeps its entry. Where origin/main cannot be read (a shallow CI checkout, the
//    first commit of the list) this rule is silent; the pre-push hook has it.
//
// What counts as taking one:
// - any import, re-export, dynamic import or require of kernel/data/supabase,
//   by alias or by relative path, except of a name in HARMLESS. A client added
//   to that file later is therefore refused without a change here. Type-only
//   imports are erased and do not count.
// - the same from a module that passes a client on: re-exports it, exports the
//   imported name, or exports a constant that is it. Such modules are found
//   anywhere in the tree, and followed through one another.
// - a value import from a @supabase/ package, or the name SUPABASE_SECRET_KEY,
//   which is how a file would build a client of its own.
// - a dynamic import or require whose module is worked out at run time, since
//   nothing here can say what it loads.
//
// kernel/data/supabase/server and /browser are different modules: they act as
// the signed-in visitor and are not counted.
//
// Blind spots, not rules: a function or an object that hands the client back,
// a specifier written with escapes, and a door of another entity that reads
// without asking whose rows it may return. Tests are skipped.
//
// In the public fork some portal files are gone, so there rule 2 is silent.
//
//   node scripts/check-portal-reads.mjs                    check
//   node scripts/check-portal-reads.mjs --write-baseline   take off the list what no longer belongs
//   node scripts/check-portal-reads.mjs --root <dir> ...   another tree
//
// Deliberately dependency-free (Node built-ins only), like the other gates.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baselineOnMain, renamesSinceMain } from "./check-access-may.mjs";
import { dynamicSpecifierPrefixes, importSpecifiers, stripComments } from "./check-entity-imports.mjs";
import { listSourceFiles } from "./check-table-ownership.mjs";
import { isForkTree } from "./fork-tree.mjs";

export const BASELINE_FILE = "scripts/portal-reads-baseline.json";
const PORTAL = "entities/portal/";
const CLIENT_MODULE = "kernel/data/supabase";

/** The portal files that may take the client, each with its reason. */
export const APPROVED = {
  "entities/portal/lib/data.ts": "The limited path itself: every read it returns is already filtered to the visitor's company or person, and its one write, a program's plan, is refused for a program of another company.",
  "entities/portal/lib/lists.ts":
    "The staff list of every survey, for the admin Surveys page, which has its own guard. No portal page uses it, so there is no visitor to limit it to.",
};

/** What kernel/data/supabase.ts exports that cannot read anything. Every other name is refused. */
export const HARMLESS = new Set(["Json", "CompanyOsInsert", "CompanyOsUpdate", "rpcArgs"]);

const STATEMENT =
  /\b(import|export)\s*(type\b(?!\s*(?:,|from\b)))?\s*((?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|\*(?:\s*as\s+[\w$]+)?)|[\w$]+)\s*from\s*(["'])([^"']+)\4/g;

/** A braced list as [{ name, as }], its inline types left out. */
function bracedNames(list) {
  return list
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !/^type\s/.test(part))
    .map((part) => {
      const [name, as] = part.split(/\s+as\s+/).map((s) => s.trim().replace(/^["']|["']$/g, ""));
      return { name, as: as ?? name };
    });
}

/** The names an import or export clause carries. The whole module is the name "*". */
function clauseNames(clause) {
  const braces = /\{([^}]*)\}/.exec(clause);
  const names = braces ? bracedNames(braces[1]) : [];
  const rest = clause.replace(/\{[^}]*\}/, "").trim();
  const star = /\*(?:\s*as\s+([\w$]+))?$/.exec(rest);
  if (star) names.push({ name: "*", as: star[1] ?? "*" });
  const lone = /^[\w$]+/.exec(rest);
  if (lone) names.push({ name: "default", as: lone[0] });
  return names;
}

/**
 * What a source loads: { uses: [{ exported, spec, names }], rest }, where `rest`
 * is the code without its import and re-export statements. A load the
 * statement pattern does not recognise is kept as the whole module, so a form
 * it misses is refused and not missed.
 */
function read(source) {
  const uses = [];
  const rest = stripComments(source).replace(STATEMENT, (_all, keyword, typeOnly, clause, _quote, spec) => {
    if (!typeOnly) uses.push({ exported: keyword === "export", spec, names: clauseNames(clause) });
    return "";
  });
  for (const spec of importSpecifiers(rest)) uses.push({ exported: false, spec, names: [{ name: "*", as: null }] });
  return { uses, rest };
}

const moduleName = (file) => file.replace(/\.(ts|tsx|js|jsx|mjs)$/, "").replace(/\/(index)?$/, "");

/** The module a specifier names from `file`, without extension or /index, or null for a package. */
function moduleAt(spec, file) {
  if (spec.startsWith("@/")) return moduleName(path.posix.normalize(spec.slice(2)));
  if (/^\.\.?(\/|$)/.test(spec)) return moduleName(path.posix.join(path.posix.dirname(file), spec));
  return null;
}

/** The names of one use that are a full-access client. `clients` maps a module to a test on its export names. */
function clientNames(use, file, clients) {
  const isClient = clients.get(moduleAt(use.spec, file));
  return isClient ? use.names.filter((n) => isClient(n.name)) : [];
}

/** The export names under which a module passes a client on. */
function passedOn(file, { uses, rest }, clients) {
  const out = new Set();
  const local = new Set();
  for (const use of uses) {
    for (const n of clientNames(use, file, clients)) (use.exported ? out : local).add(n.as);
  }
  local.delete(null);
  if (local.size === 0) return out;

  // A constant is the client unless the chain after it goes on to a query.
  const constants = [...rest.matchAll(/\b(export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=;]+)?=\s*\(?\s*([\w$]+)\b(?!(?:\s*\??\.\s*[\w$]+(?:\([^()]*\))?)*?\s*\??\.\s*(?:from|rpc|channel)\s*[(<])/g)];
  for (let before = -1; before !== local.size; ) {
    before = local.size;
    for (const [, , name, value] of constants) if (local.has(value)) local.add(name);
  }
  for (const [, exported, name] of constants) if (exported && local.has(name)) out.add(name);
  for (const m of rest.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const n of bracedNames(m[1])) if (local.has(n.name)) out.add(n.as);
  }
  const byDefault = /\bexport\s+default\s+([\w$]+)\s*(?:;|\n|$)/.exec(rest);
  if (byDefault && local.has(byDefault[1])) out.add("default");
  return out;
}

/** Every module that gives out a full-access client, found by following those that pass one on. */
function clientModules(files, sourceOf) {
  const clients = new Map([[CLIENT_MODULE, (name) => !HARMLESS.has(name)]]);
  const parsed = new Map();
  const readOnce = (file) => {
    if (!parsed.has(file)) parsed.set(file, read(sourceOf(file)));
    return parsed.get(file);
  };
  // The first pass can only find modules that import the client's own file, so
  // it parses only those that name it. Later passes run when one was found.
  let candidates = files.filter((file) => moduleName(file) !== CLIENT_MODULE && sourceOf(file).includes("supabase"));
  const sizes = new Map();
  for (let grew = true; grew; candidates = files.filter((file) => moduleName(file) !== CLIENT_MODULE)) {
    grew = false;
    for (const file of candidates) {
      const names = passedOn(file, readOnce(file), clients);
      if (names.size <= (sizes.get(file) ?? 0)) continue;
      sizes.set(file, names.size);
      clients.set(moduleName(file), (name) => name === "*" || names.has("*") || names.has(name));
      grew = true;
    }
  }
  return clients;
}

/** Every portal file that takes a full-access client and is not approved: { file: [why] }, sorted. */
export function collect(root) {
  const files = listSourceFiles(root);
  const sources = new Map();
  const sourceOf = (file) => {
    if (!sources.has(file)) sources.set(file, fs.readFileSync(path.join(root, file), "utf8"));
    return sources.get(file);
  };
  const clients = clientModules(files, sourceOf);
  const found = {};
  for (const file of files) {
    if (!file.startsWith(PORTAL) || file in APPROVED) continue;
    const { uses, rest } = read(sourceOf(file));
    const why = [];
    for (const use of uses) {
      const names = clientNames(use, file, clients).map((n) => (n.name === "*" ? "everything" : n.name));
      if (names.length > 0) why.push(`takes ${names.join(", ")} from ${moduleAt(use.spec, file)}`);
      if (use.spec.startsWith("@supabase/") && use.names.length > 0) why.push(`can build its own client from ${use.spec}`);
    }
    if (/\bSUPABASE_SECRET_KEY\b/.test(rest)) why.push("names SUPABASE_SECRET_KEY");
    if (dynamicSpecifierPrefixes(rest).length > 0) why.push("loads a module worked out at run time, which cannot be checked");
    if (why.length > 0) found[file] = why;
  }
  return found;
}

export function loadBaseline(root) {
  const file = path.join(root, BASELINE_FILE);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
}

/** One line per problem, comparing the files found with the list, and the list with main's. */
export function compare(found, baseline, { fork = false, onMain = null, renamedFrom = {} } = {}) {
  const problems = [];
  for (const [file, why] of Object.entries(found)) {
    if (!baseline.includes(file)) problems.push(`${file}: ${why.join("; ")}`);
  }
  for (const file of baseline) {
    if (!(file in found)) {
      if (!fork) problems.push(`${file}: no longer takes the full-access client. Stale: take it off the list with --write-baseline`);
      continue;
    }
    const was = renamedFrom[file];
    const moved = Boolean(was) && Boolean(onMain?.includes(was)) && !baseline.includes(was);
    if (onMain && !onMain.includes(file) && !moved) problems.push(`${file}: not on the list on main, which only shrinks`);
  }
  return problems;
}

/** Writes the list down to the tree. Refuses, writing nothing, when a file would be added. */
export function writeBaseline(root) {
  const files = Object.keys(collect(root));
  const baseline = loadBaseline(root);
  const added = files.filter((file) => !baseline.includes(file));
  if (added.length > 0) return { written: false, added };
  fs.writeFileSync(path.join(root, BASELINE_FILE), `${JSON.stringify(files, null, 2)}\n`);
  return { written: true, added };
}

function main() {
  const argv = process.argv.slice(2);
  const rootAt = argv.indexOf("--root");
  const root = rootAt === -1 ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..") : path.resolve(argv[rootAt + 1] ?? ".");
  const why =
    "A portal file reads through portalRead in entities/portal/lib/data.ts, which limits the rows to the visitor's own company or person. " +
    "See the header of scripts/check-portal-reads.mjs.";

  if (argv.includes("--write-baseline")) {
    const { written, added } = writeBaseline(root);
    if (!written) {
      for (const file of added) console.error(`would add ${file}`);
      console.error(`\ncheck-portal-reads: refusing to write: the list only shrinks. ${why}`);
      process.exit(1);
    }
    console.log(`check-portal-reads: wrote ${BASELINE_FILE}.`);
    return;
  }

  const baseline = loadBaseline(root);
  const problems = compare(collect(root), baseline, { fork: isForkTree(root), onMain: baselineOnMain(root, BASELINE_FILE), renamedFrom: renamesSinceMain(root) });
  if (problems.length > 0) {
    for (const line of problems) console.error(line);
    console.error(`\ncheck-portal-reads: ${problems.length} problem(s). ${why}`);
    process.exit(1);
  }
  console.log(`check-portal-reads: ${baseline.length} listed portal file(s) still take the full-access client; no others do.`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
