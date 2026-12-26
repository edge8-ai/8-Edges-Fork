// Copies one module, whole, from another checkout of this codebase into this
// one, and proves nobody has edited the copy since (I2.316.4).
//
//   npm run module:copy -- <entity> --from <checkout>             copy, and record what was copied
//   npm run module:copy -- <entity> --from <checkout> --dry-run   say what a copy would change
//   npm run check:module-copies                                   fail if a copied file was changed here
//
// A copy goes one way. The module is changed and tested where it is written and
// arrives here with this command, so the next copy is a replacement and never a
// merge. A file this side has to own (its permissions, its own seed) is named
// under `own` in the module's record, `entities/<entity>/.module-copy.json`: a
// copy never writes or removes it. An entry ending in / is a whole folder.
//
// The record holds a hash per copied file, so the check needs no other
// checkout, and it runs with the other gates.
//
// Where this repository keeps a client-data list (scripts/client-data-modules.json),
// the source is read against it BEFORE anything is written, and one finding
// stops the copy (scripts/check-client-data.mjs). There is no flag to skip it.
//
// Deliberately dependency-free (Node built-ins only), like the other gates.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE, checkClientData, filesUnder, loadConfig } from "./check-client-data.mjs";

export const RECORD = ".module-copy.json";

const inModule = (root, entity) => {
  const base = `entities/${entity}`;
  return (filesUnder(root, base) ?? []).map((f) => f.slice(base.length + 1));
};

/** Whether this side owns a file, so that a copy leaves it alone. */
export const isOwn = (own, rel) => rel === RECORD || own.some((o) => (o.endsWith("/") ? rel.startsWith(o) : rel === o));

/** A file's hash with line endings levelled, so a checkout that turns LF into CRLF is not a change. */
export function hashOf(buffer) {
  return createHash("sha256").update(buffer.toString("latin1").replace(/\r\n/g, "\n"), "latin1").digest("hex");
}

export function loadRecord(root, entity) {
  const file = path.join(root, "entities", entity, RECORD);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

/** What a copy would do: every file it covers, those to write, and those to remove. */
export function plan(sourceRoot, targetRoot, entity, own = []) {
  const read = (root, rel) => fs.readFileSync(path.join(root, "entities", entity, rel));
  const source = inModule(sourceRoot, entity).filter((rel) => !isOwn(own, rel));
  const target = new Set(inModule(targetRoot, entity).filter((rel) => !isOwn(own, rel)));
  return {
    source,
    write: source.filter((rel) => !target.has(rel) || hashOf(read(sourceRoot, rel)) !== hashOf(read(targetRoot, rel))),
    remove: [...target].filter((rel) => !source.includes(rel)),
  };
}

/** The files of a copied module that no longer match its record: changed, missing or added here. */
export function drift(root, entity) {
  const record = loadRecord(root, entity);
  const at = (rel) => path.join(root, "entities", entity, rel);
  const problems = [];
  for (const [rel, hash] of Object.entries(record.files)) {
    if (!fs.existsSync(at(rel))) problems.push(`entities/${entity}/${rel}: missing`);
    else if (hashOf(fs.readFileSync(at(rel))) !== hash) problems.push(`entities/${entity}/${rel}: changed here`);
  }
  for (const rel of inModule(root, entity)) {
    if (!isOwn(record.own, rel) && !(rel in record.files)) problems.push(`entities/${entity}/${rel}: added here`);
  }
  return problems;
}

/** Every module in the tree that arrived as a copy. */
export function copiedModules(root) {
  const dir = path.join(root, "entities");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((e) => fs.existsSync(path.join(dir, e, RECORD))).sort();
}

function gitOf(dir, entity) {
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return { commit: git("rev-parse", "HEAD"), uncommitted: git("status", "--porcelain", "--", `entities/${entity}`) !== "" };
  } catch {
    return { commit: null, uncommitted: null };
  }
}

/** Copies the module and writes its record. Returns { problems } and writes nothing when the source is refused. */
export function copyModule(sourceRoot, targetRoot, entity, { dryRun = false } = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(entity ?? "")) return { problems: ["name the module to copy, as its folder under entities/ is called"] };
  if (!fs.existsSync(path.join(sourceRoot, "entities", entity))) return { problems: [`no entities/${entity} under ${sourceRoot}`] };
  if (path.resolve(sourceRoot) === path.resolve(targetRoot)) return { problems: ["the source and this checkout are the same folder"] };
  if (loadRecord(sourceRoot, entity)) return { problems: [`entities/${entity} is itself a copy there: copy it from where it is written`] };

  const own = loadRecord(targetRoot, entity)?.own ?? [];
  const { source, write, remove } = plan(sourceRoot, targetRoot, entity, own);
  if (fs.existsSync(path.join(targetRoot, CONFIG_FILE))) {
    const paths = source.map((rel) => `entities/${entity}/${rel}`);
    const { problems } = checkClientData(sourceRoot, { paths, config: loadConfig(targetRoot) });
    if (problems.length > 0) return { problems };
  }
  const git = gitOf(sourceRoot, entity);
  if (dryRun) return { problems: [], source, write, remove, git };

  const at = (root, rel) => path.join(root, "entities", entity, rel);
  for (const rel of write) {
    fs.mkdirSync(path.dirname(at(targetRoot, rel)), { recursive: true });
    fs.writeFileSync(at(targetRoot, rel), fs.readFileSync(at(sourceRoot, rel)));
  }
  for (const rel of remove) fs.rmSync(at(targetRoot, rel));
  const record = {
    $comment: "Written by scripts/copy-module.mjs. The files below are copies: change them where the module is written, never here. `own` names this side's files, which a copy leaves alone.",
    source: git,
    own,
    files: Object.fromEntries(source.map((rel) => [rel, hashOf(fs.readFileSync(at(targetRoot, rel)))])),
  };
  fs.writeFileSync(at(targetRoot, RECORD), `${JSON.stringify(record, null, 2)}\n`);
  return { problems: [], source, write, remove, git };
}

function main(argv) {
  const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const root = path.resolve(after("--root") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));

  if (argv.includes("--check")) {
    const modules = copiedModules(root);
    const problems = modules.flatMap((entity) => drift(root, entity));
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
  const { problems, source, write, remove, git } = copyModule(path.resolve(from), root, argv[0], { dryRun });
  if (problems.length > 0) {
    for (const line of problems) console.error(line);
    console.error("\ncopy-module: nothing was copied.");
    return 1;
  }
  for (const rel of write) console.log(`  write   ${rel}`);
  for (const rel of remove) console.log(`  remove  ${rel}`);
  console.log(`${dryRun ? "copy-module: dry run, nothing written" : "copy-module: copied"}: ${write.length} to write, ${remove.length} to remove, ${source.length} in the module.`);
  if (git.uncommitted) console.log("The source has uncommitted changes in this module, so what was copied is not any commit.");
  return 0;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
