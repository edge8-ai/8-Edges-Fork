// The connector's tools: what an AI working for an Academy admin can do to the
// Academy's courses. Each tool is a plain function over lib/course/catalog.ts,
// so the rules are the catalog's and nothing here decides what a sound course
// is. The route (api/academy/mcp) has already established who is calling.
//
// Every write goes to a draft. Nothing here changes what a learner sees except
// publish_draft. One tool reaches outside the app: voice_films, which has the
// films' words read out by the voice service (lib/course/voice-service.ts).
import { z } from "zod";
import { McpText, type McpTool } from "@/kernel/mcp/protocol";
import { changeDraft, discardDraft, getCourseRow, listCourseRows, publishDraft, reviewDraft, saveDraft, type Change, type DraftResult } from "../course/catalog";
import { voiceFilms } from "../course/narrate";
import { RowBusy, type CourseRow } from "../course/rows";
import { voiceIsOld, type Speak } from "../course/voice";
import { COURSE_GUIDE } from "./guide";

/** Who is calling, and where the app is, as far as a tool needs to know. */
export type ConnectorActor = { personId: string; origin: string };

/** What the tools need from where they run. `speak` is the voice service; without it voice_films says it is not set up. */
export type ConnectorHost = { speak?: Speak };

export const SERVER_INSTRUCTIONS = [
  "This server edits the courses of the Academy, the training app the company's staff learn from.",
  "Before writing or changing any course content, call get_course_guide: it has the course format and the rules.",
  "The one rule: nothing goes into a course that the company did not say. Where the source is silent, leave it out and ask the person.",
  "Personal details stay out of a course: customers' and staff names, addresses, phone numbers, logins.",
  "Every change is saved as a draft that learners do not see. Give the person the draft's address to look through, tell them what it changes, and call publish_draft only after they have said, in this conversation, to publish it.",
  "A course's films are silent until voice_films has read their words out. Call it yourself, without being asked, straight after every save_draft or change_draft that leaves a film without a voice (save_draft's answer says so), and keep calling it until done is true: the person expects the films to speak when they open the draft. Lines that did not change are never read again, so a later change to the words costs little.",
].join(" ");

const json = (value: unknown) => new McpText(JSON.stringify(value, null, 1));
const refused = (value: unknown) => new McpText(JSON.stringify(value, null, 1), true);

/** A tool's arguments as the client's AI reads them. tools.test.ts holds each one to the zod object that checks the call. */
const args = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const SLUG = { type: "string", description: "The course's slug, as list_courses gives it." };

/** A row that kept changing under a write is said in its own words: nothing was saved, and trying again is right. */
const orBusy = (run: McpTool["run"]): McpTool["run"] => async (input) => {
  try {
    return await run(input);
  } catch (error) {
    if (error instanceof RowBusy) return refused({ error: error.message });
    throw error;
  }
};

export function connectorTools(actor: ConnectorActor, now: () => Date = () => new Date(), host: ConnectorHost = {}): McpTool[] {
  const lookThrough = (slug: string) => `${actor.origin}/team/academy/${slug}/?draft=1`;
  const liveAt = (slug: string) => `${actor.origin}/team/academy/${slug}/`;

  const describe = (r: CourseRow) => {
    const shown = r.published ?? r.draft;
    return {
      slug: r.slug,
      title: shown?.title,
      line: shown?.line,
      live: !r.published ? "not published: learners do not see this course yet" : r.version === 0 ? "live, as written in the app's code; never changed through this connector" : `live, version ${r.version}, published ${r.published_at}`,
      draft: !r.draft ? "none" : r.draft_at ? `waiting, saved ${r.draft_at}${r.draft_by === actor.personId ? " by you" : " by someone else"}` : "waiting, written in the app's code",
      modules: shown?.modules.map((m) => ({ key: m.key, kind: m.kind, title: m.title, steps: m.steps.map((s) => s.type).join(", ") })),
      films: Object.keys(shown?.films ?? {}),
    };
  };

  const saved = (result: DraftResult): McpText => {
    if (!result.ok) return refused({ saved: false, problems: result.problems, next: "Nothing was saved. Fix every problem and send it again." });
    // A film with no narration, or narration of words it no longer has: the draft would play it silent, or saying the old words.
    const silent = Object.entries(result.row.draft?.films ?? {}).filter(([id, film]) => !film.audio || voiceIsOld(id, film, result.row.published?.films?.[id]));
    return json({
      saved: true,
      slug: result.row.slug,
      asDraft: "Learners do not see this until it is published.",
      lookThrough: lookThrough(result.row.slug),
      whatPublishingWouldChange: result.differences.length > 0 ? result.differences : ["Nothing: the draft is the same as what is published."],
      warnings: result.warnings,
      ...(silent.length > 0
        ? {
            filmsWithoutVoice: silent.map(([, film]) => film.title),
            next: `${silent.length === 1 ? "One film plays" : `${silent.length} films play`} without a voice, or with the voice of words they no longer have. Call voice_films for this course now, without waiting to be asked, and keep calling it until done is true; tell the person the voice is being made (about a minute for every five lines). Then give them the lookThrough address (they open it signed in to the app), and tell them what would change and any warning, in plain words. Publish only when they say to.`,
          }
        : { next: "Give the person the lookThrough address (they open it signed in to the app), and tell them what would change and any warning, in plain words. Publish only when they say to." }),
    });
  };

  const tools: McpTool[] = [
    {
      name: "list_courses",
      title: "List the Academy's courses",
      description: "Every course in the Academy: its slug, title and line, whether it is live, whether a draft is waiting, and its modules with their steps. Start here.",
      readOnly: true,
      input: z.object({}),
      inputJsonSchema: args({}),
      run: async () => json((await listCourseRows()).map(describe)),
    },
    {
      name: "get_course_guide",
      title: "Read how a course is written",
      description: "The course format, part by part: the course, its modules, each kind of step (watch, read, quiz, checklist, learned), the HTML the notes may use, how to write quiz questions and films, and what this connector cannot do. Read it before writing or changing course content.",
      readOnly: true,
      input: z.object({}),
      inputJsonSchema: args({}),
      run: async () => new McpText(COURSE_GUIDE),
    },
    {
      name: "get_course",
      title: "Read one course",
      description: "The whole of one course as JSON. version \"published\" (the default) is what learners see; \"draft\" is the waiting change, if there is one. Read a course before changing it.",
      readOnly: true,
      input: z.object({ slug: z.string(), version: z.enum(["published", "draft"]).optional() }),
      inputJsonSchema: args({ slug: SLUG, version: { type: "string", enum: ["published", "draft"], description: "Which copy to read. Defaults to published." } }, ["slug"]),
      run: async (input) => {
        const row = await getCourseRow(String(input.slug));
        if (!row) return refused({ error: `There is no course with the slug "${String(input.slug)}".` });
        const version = input.version === "draft" ? "draft" : "published";
        const course = version === "draft" ? row.draft : row.published;
        if (!course) return refused({ error: version === "draft" ? "This course has no draft. Read the published copy." : "This course has not been published. Read its draft." });
        return json({ ...describe(row), reading: version, course });
      },
    },
    {
      name: "save_draft",
      title: "Save a whole course as a draft",
      description: "Save a complete course as a draft: a new course, or a full rewrite of an existing one (the course's slug decides which). The draft is checked against every rule first and nothing is saved if it fails; the problems come back as sentences to fix. For a small change to an existing course use change_draft instead, which leaves everything else as it was. Learners see nothing until publish_draft.",
      readOnly: false,
      input: z.object({ course: z.record(z.unknown()) }),
      inputJsonSchema: args({ course: { type: "object", description: "The whole course object, in the format get_course_guide describes. Leave status out." } }, ["course"]),
      run: async (input) => saved(await saveDraft(actor.personId, input.course, now())),
    },
    {
      name: "change_draft",
      title: "Change part of a course",
      description: [
        "Edit one or more parts of a course and keep the result as its draft. It starts from the waiting draft if there is one, and from the published course if not, so everything you do not name stays as it was.",
        "Each change names a part:",
        "\"details\" with value { title?, line?, source? };",
        "\"module\" with key and value: the whole module to add or replace (its key must equal key), or null to remove it; give before (another module's key) to place it, otherwise a new one goes last and an existing one stays where it is;",
        "\"film\" with key (the film's id) and value: the whole film to add or replace, or null to remove it.",
        "The result is checked against every rule and nothing is saved if it fails.",
      ].join(" "),
      readOnly: false,
      input: z.object({
        slug: z.string(),
        changes: z.array(z.object({ part: z.enum(["details", "module", "film"]), key: z.string().optional(), value: z.unknown(), before: z.string().optional() })).min(1),
      }),
      inputJsonSchema: args(
        {
          slug: SLUG,
          changes: {
            type: "array",
            minItems: 1,
            items: args(
              {
                part: { type: "string", enum: ["details", "module", "film"] },
                key: { type: "string", description: "For a module: its key. For a film: its id." },
                value: { description: "The new value of the part. null removes a module or a film." },
                before: { type: "string", description: "For a module: the key of the module to place it before." },
              },
              ["part", "value"],
            ),
          },
        },
        ["slug", "changes"],
      ),
      run: async (input) => {
        const changes = input.changes as { part: Change["part"]; key?: string; value?: unknown; before?: string }[];
        const missing = changes.find((c) => c.part !== "details" && !c.key);
        if (missing) return refused({ saved: false, problems: [`A ${missing.part} change needs a key.`] });
        const unset = changes.find((c) => c.value === undefined || (c.part === "details" && (typeof c.value !== "object" || c.value === null)));
        if (unset) return refused({ saved: false, problems: [`The ${unset.part} change has no value. Send the new value, or null to remove a module or a film.`] });
        return saved(await changeDraft(actor.personId, String(input.slug), changes as Change[], now()));
      },
    },
    {
      name: "voice_films",
      title: "Give a course's films their narration",
      description: [
        "Have the words of a course's films read out, so the films play with a voice. It reads each card's `say` exactly as written, always in the same voice, and keeps the result in the course's draft; a film that already has a narration reading its words is left alone.",
        "The voice service reads five lines a minute, so one call is one round of under a minute that reads about four lines: the answer says which films are voiced and which are waiting. While done is false, call again with the same arguments, straight away, until done is true; every call reads more. Lines already read are kept, so nothing is paid for twice.",
        "Call it yourself, without being asked, straight after save_draft or change_draft leaves a film without a voice (their answer lists filmsWithoutVoice): the person expects the films to speak when they open the draft. Lines that did not change are never read again, so a later change to the words costs little. When done, give the person the lookThrough address to listen, in their own browser, before they say to publish.",
      ].join(" "),
      readOnly: false,
      openWorld: true,
      input: z.object({ slug: z.string(), films: z.array(z.string()).optional() }),
      inputJsonSchema: args({ slug: SLUG, films: { type: "array", items: { type: "string" }, description: "The ids of the films to voice. Leave out for every film of the course." } }, ["slug"]),
      run: async (input) => {
        if (!host.speak) return refused({ voiced: false, error: "The voice service is not set up where this connector runs, so no narration can be made here. Tell the person; whoever looks after the app can set it up." });
        const slug = String(input.slug);
        let round;
        try {
          round = await voiceFilms(actor.personId, slug, now(), { speak: host.speak, only: input.films as string[] | undefined });
        } catch (error) {
          return refused({ voiced: false, error: `The narration could not be made: ${error instanceof Error ? error.message : String(error)}. Lines already read are kept; nothing else was changed.` });
        }
        if (!round.ok) return refused({ voiced: false, problems: round.problems });
        const of = (state: string) => round.films.filter((f) => f.state === state);
        return json({
          slug,
          done: round.done,
          voicedNow: of("voiced").map((f) => f.title),
          alreadyVoiced: of("already").map((f) => f.title),
          waiting: of("waiting").map((f) => ({ film: f.title, linesLeft: f.linesLeft })),
          ...(round.saved
            ? { asDraft: "Learners do not hear this until the draft is published.", lookThrough: lookThrough(slug), whatPublishingWouldChange: round.saved.differences, warnings: round.saved.warnings }
            : {}),
          next: round.done
            ? round.saved
              ? "Every film asked for has its narration. Give the person the lookThrough address to listen (signed in, in their own browser), and publish only when they say to."
              : "Every film asked for already had its narration. Nothing was changed."
            : `Not finished: the voice service reads five lines a minute, and its next turn is in about ${Math.ceil(round.waitSeconds ?? 60)} seconds. Call voice_films again with the same arguments, and tell the person it is under way.`,
        });
      },
    },
    {
      name: "review_draft",
      title: "See what a draft would change",
      description: "For a course with a waiting draft: the address where the person can look it through as a learner would see it, what publishing it would change, a sentence each, and any warning: about people already working on the course, or a film whose narration no longer reads its words. Use it to show the person what they are about to publish.",
      readOnly: true,
      input: z.object({ slug: z.string() }),
      inputJsonSchema: args({ slug: SLUG }, ["slug"]),
      run: async (input) => {
        const found = await reviewDraft(String(input.slug));
        if (!found) return refused({ error: "This course has no draft." });
        return json({
          slug: found.row.slug,
          lookThrough: lookThrough(found.row.slug),
          whatPublishingWouldChange: found.differences.length > 0 ? found.differences : ["Nothing: the draft is the same as what is published."],
          warnings: found.warnings,
        });
      },
    },
    {
      name: "discard_draft",
      title: "Throw a draft away",
      description: "Delete a course's waiting draft. What learners see is untouched. This cannot be undone, so do it only when the person asks.",
      readOnly: false,
      destructive: true,
      input: z.object({ slug: z.string() }),
      inputJsonSchema: args({ slug: SLUG }, ["slug"]),
      run: async (input) => {
        const result = await discardDraft(String(input.slug));
        return result.ok ? json({ discarded: true, slug: String(input.slug) }) : refused({ discarded: false, error: result.error });
      },
    },
    {
      name: "publish_draft",
      title: "Publish a draft to learners",
      description: "Replace what learners see with the course's draft. Call it only after the person has seen what would change (review_draft) and has said, in this conversation, to publish. If there is a warning (publishing would affect people already working on the course, or a film's narration no longer reads its words), it is refused with the warnings: tell the person, and call again with acknowledge_warnings true only if they say to go ahead.",
      readOnly: false,
      input: z.object({ slug: z.string(), acknowledge_warnings: z.boolean().optional() }),
      inputJsonSchema: args({ slug: SLUG, acknowledge_warnings: { type: "boolean", description: "True only after the person has been told the warnings and said to publish anyway." } }, ["slug"]),
      run: async (input) => {
        const result = await publishDraft(actor.personId, String(input.slug), input.acknowledge_warnings === true, now());
        if (!result.ok) return refused({ published: false, error: result.error, problems: result.problems, warnings: result.warnings });
        return json({ published: true, slug: result.row.slug, version: result.row.version, changed: result.differences, liveAt: liveAt(result.row.slug), next: "Learners see this now. Tell the person it is live, and where." });
      },
    },
  ];
  return tools.map((tool) => ({ ...tool, run: orBusy(tool.run) }));
}
