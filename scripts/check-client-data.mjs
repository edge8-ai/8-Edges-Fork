// Fails when a module ported from a client project still carries anything of
// that client's (I2.316.2).
//
// Some modules here began in a client's own repository. Their behaviour is
// generic; the files they came from were not. Tests held real street addresses
// and phone numbers, comments named staff and quoted calls, and seeds held
// record ids. None of that may enter this repository, and git keeps whatever
// is committed once, so this runs before a port's first commit as well as with
// the other gates.
//
// The rule is refusal by default. A value that LOOKS like client data fails
// unless its own shape shows it was invented:
// - an email at a reserved domain (example.com, *.test, *.example, *.invalid);
// - a phone number from a range set aside for fiction;
// - a UUID built from a handful of repeated digits;
// - a street called Example or Sample;
// - a link to a reserved domain or localhost.
// Anything else needs a line under `allow` in scripts/client-data-modules.json,
// with the reason, so a reviewer reads every exception.
//
// Names are refused too: the client companies, the products only they use, their
// places and laws, and their card codes (`cardPrefixes`). The committed list,
// which stays out of the public fork, holds companies and
// products, never people. A person's name cannot be recognised by its shape and
// may not be listed here either, so staff and contact names come from a file
// OUTSIDE the repository, one term per line:
//
//   node scripts/check-client-data.mjs                      the gate
//   node scripts/check-client-data.mjs --terms <file>       and these names too
//   node scripts/check-client-data.mjs --path <dir> ...     these paths instead
//   node scripts/check-client-data.mjs --names              every capitalised
//                                                           word left, to read
//
// A finding prints its file, line and rule with the value masked: a log is one
// more place client data must not reach.
//
// A binary file (an image, a recording, a spreadsheet) cannot be read, so it
// fails until it is listed under `allow` by path.
//
// Deliberately dependency-free (Node built-ins only), like the other gates.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CONFIG_FILE = "scripts/client-data-modules.json";
const SKIP_DIRS = new Set(["node_modules", ".next", ".git"]);

const RESERVED_HOST = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;
const digits = (s) => s.replace(/\D/g, "");
// Numbers the Australian and North American regulators keep for fiction.
const FICTION_PHONE = /^(?:0|61)(?:491570\d{3}|[2378]5550\d{4}|[2378]7010\d{4})$|^1?\d{3}55501\d{2}$/;

/** Each rule: what it finds, and what makes a match plainly invented. */
export const RULES = [
  {
    id: "email",
    find: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g,
    invented: (v) => RESERVED_HOST.test(v.slice(v.lastIndexOf("@") + 1)),
  },
  {
    id: "phone",
    find: /(?<![\w.:/-])(?:\+\d|\(0\d\)|0\d)[\d ()-]{6,15}\d(?![\w:/-])/g,
    counts: (v) => digits(v).length >= 9 && digits(v).length <= 13,
    invented: (v) => FICTION_PHONE.test(digits(v)),
  },
  {
    id: "uuid",
    find: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    invented: (v) => new Set(v.toLowerCase().replace(/-/g, "")).size <= 4,
  },
  {
    id: "street address",
    find: /\b\d{1,5}[A-Za-z]?(?:\/\d+)?\s+(?:[A-Z][A-Za-z']+\s+){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Way|Court|Ct|Place|Pl|Crescent|Cres|Lane|Ln|Terrace|Tce|Parade|Pde|Close|Cl|Boulevard|Blvd|Highway|Hwy|Circuit|Cct|Loop|Grove|Gardens|Esplanade)\b/g,
    invented: (v) => /^\S+\s+(?:Example|Sample)\s/.test(v),
  },
  {
    id: "link",
    find: /\bhttps?:\/\/[^\s"'`<>)\]}\\]+/g,
    invented: (v) => {
      const host = v.replace(/^https?:\/\//, "").split(/[/:?#$]/)[0];
      return RESERVED_HOST.test(host);
    },
  },
  { id: "business or bank number", find: /\b(?:ABN|ACN|BSB|TFN)\b[\s:#]*\d[\d -]{4,}/g },
  { id: "recording or chat id", find: /\bobs[a-z0-9]{16,}\b|\b(?:ou|oc|om|on|cli)_[a-z0-9]{12,}\b/g },
  { id: "sum of money", find: /(?<![\w$])(?:A?\$|AUD\s?)\d[\d,]*\d(?:\.\d+)?/g },
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A matcher for a list of names. A name matches at a word's start, whatever
 * follows it, and across the ways code writes it: "Acme Homes", acmeHomes, acme_homes, ACME-HOMES.
 */
export function namesPattern(names) {
  const parts = [...new Set(names.map((n) => n.trim()).filter(Boolean))].map((n) =>
    n.split(/\s+/).map(escapeRegExp).join("[\\s_.-]*"),
  );
  if (parts.length === 0) return null;
  return new RegExp(parts.join("|"), "gi");
}

/**
 * Whether a name found at `index` really starts there. A letter before it means
 * it is the inside of a longer word ("pacme"), unless the name opens a new hump
 * of a joined one (fromAcme, HTTPAcme).
 */
function startsAWord(text, index, value) {
  const before = text[index - 1] ?? "";
  return !/[A-Za-z]/.test(before) || /[A-Z]/.test(value[0]);
}

/** A matcher for a client board's card codes (AH.12, AH.12.3), or null for no prefixes. */
export function codesPattern(prefixes) {
  return prefixes.length === 0 ? null : new RegExp(`\\b(?:${prefixes.map(escapeRegExp).join("|")})[.-]\\d{1,4}(?:\\.\\d+)*\\b`, "g");
}

export function loadConfig(root) {
  const file = path.join(root, CONFIG_FILE);
  const c = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  return { modules: c.modules ?? [], names: c.names ?? [], cardPrefixes: c.cardPrefixes ?? [], allow: c.allow ?? [] };
}

/** Every file under a path (or the path itself), repo-relative. */
export function filesUnder(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  if (fs.statSync(abs).isFile()) return [rel];
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(full);
      } else out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  walk(abs);
  return out.sort();
}

/** The first two characters and the length: enough to find the value, not to learn it. */
export function mask(value) {
  return `${value.slice(0, 2)}… (${value.length} characters)`;
}

/** Findings in one text: [{ line, rule, value }]. File names are scanned as text too. */
export function scanText(text, { names = null, codes = null, allowed = new Set() } = {}) {
  const out = [];
  const lineAt = (i) => text.slice(0, i).split("\n").length;
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.find)) {
      const value = m[0].trim();
      if (rule.counts && !rule.counts(value)) continue;
      if (rule.invented?.(value) || allowed.has(value)) continue;
      out.push({ line: lineAt(m.index), rule: rule.id, value });
    }
  }
  for (const m of codes ? text.matchAll(codes) : []) {
    if (!allowed.has(m[0])) out.push({ line: lineAt(m.index), rule: "client card code", value: m[0] });
  }
  if (names) {
    for (const m of text.matchAll(names)) {
      if (startsAWord(text, m.index, m[0]) && !allowed.has(m[0])) out.push({ line: lineAt(m.index), rule: "client name", value: m[0] });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

/** `config` is another tree's list, when what is read is not in the repository yet (copy-module.mjs). */
export function checkClientData(root, { paths = null, terms = [], config = loadConfig(root) } = {}) {
  const problems = [];
  const allowedValues = [];
  const allowedFiles = new Set();
  for (const a of config.allow) {
    if (!a.why) problems.push(`${CONFIG_FILE}: an allow entry has no "why"`);
    if (a.value) allowedValues.push(a);
    if (a.file) allowedFiles.add(a.file);
  }
  const names = namesPattern([...config.names, ...terms]);
  const codes = codesPattern(config.cardPrefixes);
  let files = 0;
  for (const rel of paths ?? config.modules) {
    const list = filesUnder(root, rel);
    if (list === null) {
      problems.push(`${rel}: listed in ${CONFIG_FILE} but not in the tree`);
      continue;
    }
    for (const file of list) {
      files += 1;
      if (allowedFiles.has(file)) continue;
      // A value kept to one folder is still refused everywhere else.
      const allowed = new Set(allowedValues.filter((a) => !a.under || file.startsWith(a.under)).map((a) => a.value));
      for (const f of scanText(file, { names, codes, allowed })) problems.push(`${file}: the file's own name: ${f.rule}`);
      const bytes = fs.readFileSync(path.join(root, file));
      if (bytes.includes(0)) {
        problems.push(`${file}: a binary file cannot be checked`);
        continue;
      }
      for (const f of scanText(bytes.toString("utf8"), { names, codes, allowed })) {
        problems.push(`${file}:${f.line}: ${f.rule}: ${mask(f.value)}`);
      }
    }
  }
  return { problems, files };
}

/** Every capitalised word in the paths, with how often it appears: what a person reads for names. */
export function capitalisedWords(root, paths) {
  const counts = new Map();
  for (const rel of paths) {
    for (const file of filesUnder(root, rel) ?? []) {
      const text = fs.readFileSync(path.join(root, file), "utf8");
      for (const m of text.matchAll(/(?<![A-Za-z])[A-Z][a-z]{2,}(?![A-Za-z])/g)) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => a[0].localeCompare(b[0]));
}

function main() {
  const argv = process.argv.slice(2);
  const valuesOf = (flag) => {
    const at = argv.indexOf(flag);
    if (at === -1) return null;
    const out = [];
    for (const a of argv.slice(at + 1)) {
      if (a.startsWith("--")) break;
      out.push(a);
    }
    return out;
  };
  const root = path.resolve(valuesOf("--root")?.[0] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const paths = valuesOf("--path");
  const termFiles = valuesOf("--terms") ?? [];
  for (const f of termFiles) {
    if (!path.relative(root, path.resolve(f)).startsWith("..")) {
      console.error("check-client-data: the terms file names people, so it must sit outside the repository.");
      process.exit(1);
    }
  }
  if (argv.includes("--names")) {
    for (const [word, n] of capitalisedWords(root, paths ?? loadConfig(root).modules)) console.log(`${n}\t${word}`);
    return;
  }
  const terms = termFiles.flatMap((f) => fs.readFileSync(f, "utf8").split("\n"));
  const { problems, files } = checkClientData(root, { paths, terms });
  if (problems.length > 0) {
    for (const line of problems) console.error(line);
    console.error(
      `\ncheck-client-data: ${problems.length} problem(s). A module ported from a client project carries nothing ` +
        `of the client's. Replace the value with an invented one, or move the rule into that company's profile. ` +
        `See the header of scripts/check-client-data.mjs.`,
    );
    process.exit(1);
  }
  console.log(`check-client-data: ${files} file(s) in ported modules carry no client data.`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
