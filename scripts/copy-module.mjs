// Copies one module, whole, from another checkout of this codebase into this
// one, and proves nobody has edited the copy since (I2.316.4).
//
//   npm run module:copy -- <module> --from <checkout>                 copy, and record what was copied
//   npm run module:copy -- <module> --from <checkout> --dry-run       say what a copy would change
//   npm run module:copy -- <module> --from <checkout> --with-shared   and bring shared files that are missing
//   npm run check:module-copies                                       fail if a copied file was changed here
//
// A module is an entity by its folder's name (replenishment) or a kernel folder
// by its path (kernel/sync).
//
// A copy goes one way. The module is changed and tested where it is written and
// arrives here with this command, so the next copy is a replacement and never a
// merge. A file this side has to own (its permissions, its own seed) is named
// under `own` in the record in the module's folder, `.module-copy.json`: a
// copy never writes or removes it. An entry ending in / is a whole folder.
//
// A module also needs things outside its folder. The copy names each shared
// file and migration it needs, and stops before writing when a shared file, a
// package, a table or a column is missing here (scripts/module-needs.mjs).
// --with-shared brings the missing shared files, never over one that is here,
// and records them under `shared` so the check guards them too. A migration is
// only ever named: this side applies it by its own rules, generates its types
// again, and then copies.
//
// The record holds a hash per copied file, so the check needs no other
// checkout, and it runs with the other gates.
//
// Where this repository keeps a client-data list (scripts/client-data-modules.json),
// the source is read against it BEFORE anything is written, and one finding
// stops the copy (scripts/check-client-data.mjs). There is no flag to skip it.
//
// Deliberately dependency-free (Node built-ins only), like the other gates.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE, checkClientData, filesUnder, loadConfig } from "./check-client-data.mjs";
import { hashOf, moduleNeeds } from "./module-needs.mjs";

export const RECORD = ".module-copy.json";

/** A module's folder: an entity is called by its name, a kernel folder by its path. */
const dirOf = (name) => (name.startsWith("kernel/") ? name : `entities/${name}`);

const inModule = (root, name) => {
  const base = dirOf(name);
  return (filesUnder(root, base) ?? []).map((f) => f.slice(base.length + 1));
};

/** Whether this side owns a file, so that a copy leaves it alone. */
export const isOwn = (own, rel) => rel === RECORD || own.some((o) => (o.endsWith("/") ? rel.startsWith(o) : rel === o));

export function loadRecord(root, name) {
  const file = path.join(root, dirOf(name), RECORD);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

/** What a copy would do: every file it covers, those to write, and those to remove. */
export function plan(sourceRoot, targetRoot, name, own = []) {
  const read = (root, rel) => fs.readFileSync(path.join(root, dirOf(name), rel));
  const source = inModule(sourceRoot, name).filter((rel) => !isOwn(own, rel));
  const target = new Set(inModule(targetRoot, name).filter((rel) => !isOwn(own, rel)));
  return {
    source,
    write: source.filter((rel) => !target.has(rel) || hashOf(read(sourceRoot, rel)) !== hashOf(read(targetRoot, rel))),
    remove: [...target].filter((rel) => !source.includes(rel)),
  };
}

/** The files of a copy that no longer match its record: changed, missing or added here. */
export function drift(root, name) {
  const record = loadRecord(root, name);
  const dir = dirOf(name);
  const problems = [];
  const recorded = [...Object.entries(record.files).map(([rel, hash]) => [`${dir}/${rel}`, hash]), ...Object.entries(record.shared ?? {})];
  for (const [file, hash] of recorded) {
    if (!fs.existsSync(path.join(root, file))) problems.push(`${file}: missing`);
    else if (hashOf(fs.readFileSync(path.join(root, file))) !== hash) problems.push(`${file}: changed here`);
  }
  for (const rel of inModule(root, name)) {
    if (!isOwn(record.own, rel) && !(rel in record.files)) problems.push(`${dir}/${rel}: added here`);
  }
  return problems;
}

/** Every module in the tree that arrived as a copy, by the name it is copied with. */
export function copiedModules(root) {
  const under = (top) => (fs.existsSync(path.join(root, top)) ? fs.readdirSync(path.join(root, top)) : []);
  const all = [...under("entities"), ...under("kernel").map((e) => `kernel/${e}`)];
  return all.filter((name) => fs.existsSync(path.join(root, dirOf(name), RECORD))).sort();
}

function writeRecord(root, name, record) {
  fs.writeFileSync(path.join(root, dirOf(name), RECORD), `${JSON.stringify(record, null, 2)}\n`);
}

/** Another record may name a shared file this copy has just replaced: its hash follows the file. */
function refreshOtherRecords(root, name, written) {
  for (const other of copiedModules(root).filter((m) => m !== name)) {
    const record = loadRecord(root, other);
    const stale = written.filter((file) => file in (record.shared ?? {}));
    for (const file of stale) record.shared[file] = hashOf(fs.readFileSync(path.join(root, file)));
    if (stale.length > 0) writeRecord(root, other, record);
  }
}

function gitOf(dir, paths) {
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return { commit: git("rev-parse", "HEAD"), uncommitted: git("status", "--porcelain", "--", ...paths) !== "" };
  } catch {
    return { commit: null, uncommitted: null };
  }
}

/**
 * Copies the module and writes its record. Returns { problems } and writes
 * nothing when the source is refused or something the module needs is missing.
 */
export function copyModule(sourceRoot, targetRoot, name, { dryRun = false, withShared = false } = {}) {
  if (!/^(?:kernel\/)?[a-z][a-z0-9-]*$/.test(name ?? "")) return { problems: ["name the module to copy: an entity by its folder's name, or a kernel folder as kernel/<folder>"] };
  const dir = dirOf(name);
  if (!fs.existsSync(path.join(sourceRoot, dir))) return { problems: [`no ${dir} under ${sourceRoot}`] };
  if (path.resolve(sourceRoot) === path.resolve(targetRoot)) return { problems: ["the source and this checkout are the same folder"] };
  if (loadRecord(sourceRoot, name)) return { problems: [`${dir} is itself a copy there: copy it from where it is written`] };

  const before = loadRecord(targetRoot, name);
  const own = before?.own ?? [];
  const { source, write, remove } = plan(sourceRoot, targetRoot, name, own);
  const files = source.map((rel) => `${dir}/${rel}`);
  const needs = moduleNeeds(sourceRoot, targetRoot, dir, files, {
    recorded: Object.keys(before?.shared ?? {}),
    copied: copiedModules(targetRoot).filter((m) => m !== name).map(dirOf),
    withShared,
  });
  const problems = [...needs.problems];
  if (fs.existsSync(path.join(targetRoot, CONFIG_FILE))) {
    problems.push(...checkClientData(sourceRoot, { paths: [...files, ...needs.bring], config: loadConfig(targetRoot) }).problems);
  }
  if (problems.length > 0) return { problems, needs };
  const git = gitOf(sourceRoot, [dir, ...needs.bring]);
  const same = new Set(needs.shared.filter((s) => s.state === "same").map((s) => s.path));
  const writeShared = needs.bring.filter((file) => !same.has(file));
  const result = { problems, needs, source, write, writeShared, remove, git };
  if (dryRun) return result;

  const written = [...write.map((rel) => `${dir}/${rel}`), ...writeShared];
  for (const file of written) {
    fs.mkdirSync(path.dirname(path.join(targetRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(targetRoot, file), fs.readFileSync(path.join(sourceRoot, file)));
  }
  for (const rel of remove) fs.rmSync(path.join(targetRoot, dir, rel));
  const hashes = (rels, base) => Object.fromEntries(rels.map((rel) => [rel, hashOf(fs.readFileSync(path.join(targetRoot, base, rel)))]));
  writeRecord(targetRoot, name, {
    $comment: "Written by scripts/copy-module.mjs. The files below are copies: change them where the module is written, never here. `own` names this side's files, which a copy leaves alone. `shared` names files outside this folder that came with it.",
    source: git,
    own,
    files: hashes(source, dir),
    shared: hashes(needs.bring, ""),
  });
  refreshOtherRecords(targetRoot, name, written);
  return result;
}

const STATES = { same: "the same here", differs: "here, with other text", missing: "missing here" };

function printNeeds({ shared, migrations, notes }) {
  for (const s of shared) console.log(`  shared     ${s.path}: ${STATES[s.state]}`);
  for (const m of migrations) console.log(`  migration  ${m.file}: ${m.here ? "here" : "not here under this name"}`);
  for (const note of notes) console.log(`  note       ${note}`);
}

function main(argv) {
  const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const root = path.resolve(after("--root") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));

  if (argv.includes("--check")) {
    const modules = copiedModules(root);
    const problems = modules.flatMap((name) => drift(root, name));
    for (const line of problems) console.error(line);
    if (problems.length > 0) {
      console.error("\ncheck-module-copies: a copied module is changed where it is written and copied again. See the header of scripts/copy-module.mjs.");
      return 1;
    }
    console.log(`check-module-copies: ${modules.length} copied module(s), each as it arrived.`);
    return 0;
  }

  const from = after("--from");
  if (!from) {
    console.error("copy-module: say where the module is written: --from <checkout>.");
    return 1;
  }
  const dryRun = argv.includes("--dry-run");
  const { problems, needs, source, write, writeShared, remove, git } = copyModule(path.resolve(from), root, argv[0], { dryRun, withShared: argv.includes("--with-shared") });
  if (needs) printNeeds(needs);
  if (problems.length > 0) {
    for (const line of problems) console.error(line);
    console.error("\ncopy-module: nothing was copied.");
    return 1;
  }
  for (const rel of [...write, ...writeShared]) console.log(`  write      ${rel}`);
  for (const rel of remove) console.log(`  remove     ${rel}`);
  console.log(`${dryRun ? "copy-module: dry run, nothing written" : "copy-module: copied"}: ${write.length} to write, ${remove.length} to remove, ${source.length} in the module, ${writeShared.length} shared to write.`);
  if (git.uncommitted) console.log("The source has uncommitted changes in these files, so what was copied is not any commit.");
  return 0;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
