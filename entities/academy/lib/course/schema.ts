// A course as data: the shape every course must have, wherever it was written,
// with the films a course can make for itself. checkCourse() (./check.ts) is
// what stands between a draft and the Academy.
import { z } from "zod";

const text = z.string().trim().min(1);
/** A key in an address or a progress record: lower case words joined by dashes. */
const key = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "lower case words joined by dashes, like before-you-start");
/** A media file of this course, in public/academy/<slug>/. */
const mediaFile = z.string().regex(/^[a-z0-9][a-z0-9._-]*\.(mp4|mp3|png|jpg|jpeg|webp)$/, "a file name in public/academy/<slug>/, like film-intro.mp3");

/** Every step is required for its module to be done unless it says required: false. */
const optional = { required: z.literal(false).optional() };

export const ChoiceQuestion = z
  .object({ open: z.literal(false).optional(), q: text, options: z.array(text).min(2), correct: z.number().int().min(0), why: text })
  .strict()
  .refine((x) => x.correct < x.options.length, { message: "correct points past the last option", path: ["correct"] });
export const OpenQuestion = z.object({ open: z.literal(true), q: text, rubric: z.array(text).min(1) }).strict();
export const QuizQuestion = z.union([OpenQuestion, ChoiceQuestion]);

const Watch = z
  .object({
    type: z.literal("watch"),
    title: text,
    /** One of this course's films, by its id. */
    film: key.optional(),
    /** The course's own video file. */
    video: mediaFile.optional(),
    /** A video still to be supplied or hosted. */
    pending: z.literal(true).optional(),
    note: text.optional(),
    ...optional,
  })
  .strict()
  .refine((x) => [x.film, x.video, x.pending].filter((v) => v !== undefined).length === 1, { message: "a watch step has exactly one of film, video or pending" });
const Read = z.object({ type: z.literal("read"), title: text, html: text, ...optional }).strict();
const Quiz = z.object({ type: z.literal("quiz"), title: text, brief: text.optional(), questions: z.array(QuizQuestion).min(1), ...optional }).strict();
const Checklist = z.object({ type: z.literal("checklist"), title: text, lines: z.array(text).min(1), ...optional }).strict();
const Learned = z.object({ type: z.literal("learned"), title: text, ...optional }).strict();
export const Step = z.union([Watch, Read, Quiz, Checklist, Learned]);

export const Module = z
  .object({
    key,
    /** "Overview", "Module 1", "Close". */
    kind: text,
    title: text,
    line: text,
    /** What the learner can do after the module. Only a module with a skill counts towards progress. */
    skill: text.optional(),
    steps: z.array(Step).min(1),
  })
  .strict();

/** One card of a film: a title, a line under it, a picture, and what the narrator says while it shows. */
export const FilmCard = z
  .object({
    title: text,
    body: text.optional(),
    icon: z.enum(["ticks"]).optional(),
    /** The title card style: dark background. */
    dark: z.literal(true).optional(),
    /** What the narrator says while this card shows. */
    say: text,
  })
  .strict();

/** A film the course makes for itself: cards of words, one after another, in step with a narration. */
export const Film = z
  .object({
    title: text,
    cards: z.array(FilmCard).min(2).max(12),
    /** The narration, once it has been made (./narrate.ts): the file, when each card's words start, and how long it runs (seconds). */
    audio: z
      .object({ file: mediaFile, starts: z.array(z.number().min(0)), duration: z.number().positive() })
      .strict()
      .optional(),
    /** The film as a video file, when there is one. */
    video: mediaFile.optional(),
  })
  .strict()
  .refine((f) => !f.audio || f.audio.starts.length === f.cards.length, { message: "audio.starts needs one time for each card", path: ["audio", "starts"] });

export const Course = z
  .object({
    slug: key,
    title: text,
    /** One line on the course card. */
    line: text,
    /** Where the content comes from: the company's documents, with their dates. */
    source: text,
    /** A draft is never shown to learners. */
    status: z.enum(["draft", "live"]),
    modules: z.array(Module).min(1),
    films: z.record(key, Film).optional(),
  })
  .strict();

export type CourseData = z.infer<typeof Course>;
export type FilmData = z.infer<typeof Film>;
