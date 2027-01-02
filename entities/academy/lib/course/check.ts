// What a course must pass before it goes anywhere near the Academy. The
// schema (schema.ts) checks the shape; this checks what the shape cannot: keys
// that repeat, films and files that are not there, a module that teaches a
// skill with nothing to practise it, and notes written in anything but the few
// HTML tags and classes the course screens are styled for.
//
// Every problem is said in words a course writer can act on, with where it is.
import { isKeptMedia } from "./media";
import { Course, type CourseData } from "./schema";

/** The tags the notes may use: the ones the course screens are styled for. */
const TAGS = new Set(["p", "h3", "h4", "b", "strong", "i", "em", "q", "br", "ul", "ol", "li", "div", "span", "table", "tr", "th", "td"]);
const VOID = new Set(["br"]);
/** The classes the course screens style inside the notes. */
const CLASSES = new Set(["two", "card", "dark", "soft", "callout", "muted", "n", "num", "says"]);
/** The one place the screens fill in themselves: the list of the course's modules. */
const DRAWN = '<ul id="modlist"></ul>';

/** Problems with a read step's HTML; none when it is fine. */
export function checkHtml(html: string): string[] {
  const problems: string[] = [];
  const rest = html.split(DRAWN).join("");
  if (/javascript:|<script|<style|<iframe|<img/i.test(rest)) problems.push("has a script, style, frame or picture tag: notes are words only");
  const open: string[] = [];
  for (const m of rest.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g)) {
    const [, closing, rawTag, attrs] = m;
    const tag = rawTag.toLowerCase();
    if (!TAGS.has(tag)) {
      problems.push(`uses <${tag}>, which the course screens do not style`);
      continue;
    }
    if (closing) {
      if (open.pop() !== tag) problems.push(`closes <${tag}> where it was not the last tag opened`);
      continue;
    }
    for (const a of attrs.matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) {
      const [, name, value] = a;
      if (name !== "class") {
        problems.push(`gives <${tag}> a ${name}: only class is allowed`);
        continue;
      }
      for (const c of value.split(/\s+/).filter(Boolean)) if (!CLASSES.has(c)) problems.push(`uses the class "${c}", which the course screens do not style`);
    }
    const leftover = attrs.replace(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g, "").replace(/\//g, "").trim();
    if (leftover) problems.push(`has "${leftover}" inside <${tag}>`);
    if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) open.push(tag);
  }
  if (open.length) problems.push(`leaves <${open.join(">, <")}> open`);
  return problems;
}

/** Where a step is, in words: "Module 1 (before-you-start), step 2". */
const at = (c: CourseData, m: number, s?: number) => `${c.modules[m].kind} (${c.modules[m].key})${s === undefined ? "" : `, step ${s + 1}`}`;

/**
 * Every problem with a course, or none. `hasMedia` says whether a file is in
 * the course's media folder; leave it out to skip that check.
 */
export function checkCourse(json: unknown, hasMedia?: (file: string) => boolean): string[] {
  const parsed = Course.safeParse(json);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".") || "the course"}: ${i.message}`);
  const c = parsed.data;
  const problems: string[] = [];

  const keys = c.modules.map((m) => m.key);
  for (const k of new Set(keys)) if (keys.filter((x) => x === k).length > 1) problems.push(`two modules have the key "${k}"`);

  const films = new Set(Object.keys(c.films ?? {}));
  const shown = new Set<string>();
  c.modules.forEach((m, mi) => {
    if (m.skill && !m.steps.some((s) => s.type === "quiz")) problems.push(`${at(c, mi)} teaches a skill but has no quiz to practise it`);
    m.steps.forEach((s, si) => {
      if (s.type === "watch" && s.film) {
        shown.add(s.film);
        if (!films.has(s.film)) problems.push(`${at(c, mi, si)} shows the film "${s.film}", which is not in this course's films`);
      }
      if (s.type === "watch" && s.video && hasMedia && !hasMedia(s.video)) problems.push(`${at(c, mi, si)} plays ${s.video}, which is not in the course's media folder`);
      if (s.type === "read") for (const p of checkHtml(s.html)) problems.push(`${at(c, mi, si)} "${s.title}": the notes ${p}`);
    });
  });

  for (const [id, f] of Object.entries(c.films ?? {})) {
    if (!shown.has(id)) problems.push(`the film "${id}" is not shown in any step`);
    if (f.audio) {
      if (hasMedia && !hasMedia(f.audio.file))
        problems.push(
          isKeptMedia(f.audio.file)
            ? `the film "${id}" has narration ${f.audio.file}, which was never made for this course: send a film's audio back as voice_films wrote it, or leave audio out and call voice_films`
            : `the film "${id}" has narration ${f.audio.file}, which is not in the course's media folder`,
        );
      const s = f.audio.starts;
      if (s[0] !== 0 || s.some((t, i) => i > 0 && t <= s[i - 1]) || s[s.length - 1] >= f.audio.duration) problems.push(`the film "${id}": its cards' start times must begin at 0, go up, and end before the narration does`);
    }
    if (f.video && hasMedia && !hasMedia(f.video)) problems.push(`the film "${id}" has the video ${f.video}, which is not in the course's media folder`);
  }
  return problems;
}
