// Fails when more files query the database directly than did before.
//
// A module's tables are easiest to change, move or test when one folder in it
// knows them. Most of this repository predates that: on 1 November 2026, 608
// files called `.from("table")`, and by 22 December 720 did, with nobody
// deciding it. This gate holds the line (I2.316.1). It does not ask for the
// old files to be rewritten; it asks new queries to go where the module keeps
// them.
//
// What it counts, per owner (each entity, `kernel`, and `app`): the source
// files that call `.from(...)` on a database client and sit outside the owner's
// `data/` folder. A file under `entities/<name>/data/` or `kernel/data/` is
// where a query belongs, so it is not counted. A second query in a file that
// already has one changes nothing: the unit is the file, so that ordinary work
// on an old screen is never blocked.
//
// `.from(` is also JavaScript's. `Array.from(`, `Buffer.from(`, a typed array's
// and `storage.from("bucket")` are not queries and are skipped. Detection is
// textual, like check-table-ownership.mjs, whose file list and comment
// stripping it shares. Tests are skipped.
//
// The gate fails when an owner's count rises, and when it falls below the
// baseline: a gain is written down by the change that made it, or the next one
// could quietly spend it. In the public fork internal files are gone and counts
// fall by themselves, so there only a rise fails.
//
//   node scripts/check-direct-queries.mjs                    check
//   node scripts/check-direct-queries.mjs --list <owner>     the files counted
//   node scripts/check-direct-queries.mjs --write-baseline   record a fall
//   node scripts/check-direct-queries.mjs --root <dir> ...   another tree
//
// `--write-baseline` refuses to raise a count. `--allow-raise` lets it, and is
// for the first write of the file and for a merge of main that brings a rise in.
//
// Deliberately dependency-free (Node built-ins only), like the other gates.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listSourceFiles, stripComments } from "./check-table-ownership.mjs";
import { isForkTree } from "./fork-tree.mjs";

export const BASELINE_FILE = "scripts/direct-query-baseline.json";

// The receiver is read only to rule out the standard library's and storage's.
export const NOT_A_QUERY = /(?:\b(?:Array|Buffer|Readable|Iterator|Observable|\w+Array)|\bstorage)\s*$/;

/** Whether a source string queries the database. */
export function queriesDirectly(source) {
  const text = stripComments(source);
  for (const m of text.matchAll(/\??\.\s*from\s*(?:<[^>()]*>)?\s*\(/g)) {
    if (!NOT_A_QUERY.test(text.slice(Math.max(0, m.index - 60), m.index))) return true;
  }
  return false;
}

/** The owner a file counts against, or null when it is where queries belong. */
export function ownerOf(file) {
  const parts = file.split("/");
  if (parts[0] === "entities") return parts[2] === "data" ? null : parts[1];
  if (parts[0] === "kernel") return parts[1] === "data" ? null : "kernel";
  return parts[0];
}

/** Every counted file: { owner: [file] }, owners and files sorted. */
export function collect(root) {
  const byOwner = {};
  for (const file of listSourceFiles(root)) {
    const owner = ownerOf(file);
    if (owner === null || !queriesDirectly(fs.readFileSync(path.join(root, file), "utf8"))) continue;
    (byOwner[owner] ??= []).push(file);
  }
  return Object.fromEntries(Object.keys(byOwner).sort().map((o) => [o, byOwner[o]]));
}

export function countsOf(byOwner) {
  return Object.fromEntries(Object.entries(byOwner).map(([owner, files]) => [owner, files.length]));
}

export function loadBaseline(root) {
  const file = path.join(root, BASELINE_FILE);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

/** One line per owner whose count moved. */
export function compare(counts, baseline, { fork = false } = {}) {
  const problems = [];
  for (const owner of [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort()) {
    const now = counts[owner] ?? 0;
    const was = baseline[owner] ?? 0;
    if (now > was) {
      const where = owner === "app" ? "an entity's data/ folder" : `${owner === "kernel" ? "kernel" : `entities/${owner}`}/data/`;
      problems.push(`${owner}: ${now} file(s) query the database directly, baseline ${was}. Put the new query in ${where}`);
    } else if (now < was && !fork) {
      problems.push(`${owner}: ${now} file(s) query the database directly, baseline ${was}. Stale: record the fall with --write-baseline`);
    }
  }
  return problems;
}

/** Writes the current counts. Refuses, writing nothing, when any would rise, unless allowRaise. */
export function writeBaseline(root, { allowRaise = false } = {}) {
  const counts = countsOf(collect(root));
  const baseline = loadBaseline(root);
  const raises = Object.entries(counts)
    .filter(([owner, n]) => n > (baseline[owner] ?? 0))
    .map(([owner, n]) => `${owner} ${baseline[owner] ?? 0} -> ${n}`);
  if (raises.length > 0 && !allowRaise) return { written: false, raises };
  fs.writeFileSync(path.join(root, BASELINE_FILE), `${JSON.stringify(counts, null, 2)}\n`);
  return { written: true, raises };
}

function main() {
  const argv = process.argv.slice(2);
  const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const root = path.resolve(after("--root") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));

  if (argv.includes("--list")) {
    for (const file of collect(root)[after("--list")] ?? []) console.log(file);
    return;
  }
  if (argv.includes("--write-baseline")) {
    const { written, raises } = writeBaseline(root, { allowRaise: argv.includes("--allow-raise") });
    if (!written) {
      for (const line of raises) console.error(`would raise ${line}`);
      console.error("\ncheck-direct-queries: refusing to write: the count of files that query directly only goes down.");
      process.exit(1);
    }
    console.log(`check-direct-queries: wrote ${BASELINE_FILE}.`);
    return;
  }
  const byOwner = collect(root);
  const problems = compare(countsOf(byOwner), loadBaseline(root), { fork: isForkTree(root) });
  if (problems.length > 0) {
    for (const line of problems) console.error(line);
    console.error(
      `\ncheck-direct-queries: ${problems.length} problem(s). \`--list <owner>\` names the files counted. ` +
        `See the header of scripts/check-direct-queries.mjs.`,
    );
    process.exit(1);
  }
  const total = Object.values(byOwner).reduce((n, files) => n + files.length, 0);
  console.log(`check-direct-queries: ${total} file(s) query the database outside a data/ folder; none above baseline.`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
