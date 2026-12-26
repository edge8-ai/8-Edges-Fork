// Two invented courses for this entity's tests: one written as live and one
// still a draft. Nothing here is anybody's training material.
import type { CourseData } from "../schema";

/** A live course: an overview, two modules that teach a skill, and a close. */
export const flyingAKite: CourseData = {
  slug: "flying-a-kite",
  title: "Flying a Kite",
  line: "Get a kite up, keep it up and bring it home.",
  source: "Source: an invented course, written for the tests.",
  status: "live",
  modules: [
    {
      key: "overview",
      kind: "Overview",
      title: "What you will learn",
      line: "The whole course on one page.",
      steps: [
        { type: "watch", title: "Why kites fly", film: "why-kites-fly" },
        { type: "read", title: "The modules", html: '<p>Two modules and a close.</p><ul id="modlist"></ul>' },
      ],
    },
    {
      key: "the-launch",
      kind: "Module 1",
      title: "The launch",
      line: "Stand with your back to the wind.",
      skill: "Can launch a kite alone",
      steps: [
        { type: "read", title: "Before you let go", html: '<h3>Check the wind</h3><p class="callout">If the grass does not move, wait.</p>' },
        { type: "watch", title: "A launch, start to finish", pending: true, required: false },
        {
          type: "quiz",
          title: "Check: the launch",
          brief: "It is a bright day with a light wind.",
          questions: [
            { q: "Where do you stand?", options: ["Facing the wind", "With your back to the wind"], correct: 1, why: "The wind lifts the kite away from you." },
            { open: true, q: "Say how you would launch with a friend.", rubric: ["Who holds the kite", "When to let go"] },
          ],
        },
      ],
    },
    {
      key: "the-landing",
      kind: "Module 2",
      title: "The landing",
      line: "Walk towards the kite as it comes down.",
      skill: "Can land a kite without breaking it",
      steps: [
        { type: "read", title: "Bringing it down", html: "<p>Wind the string in slowly, and <b>walk</b>.</p>" },
        { type: "quiz", title: "Check: the landing", questions: [{ q: "What do you do with the string?", options: ["Wind it in slowly", "Let go", "Pull hard"], correct: 0, why: "A slow wind keeps the kite steady." }] },
      ],
    },
    {
      key: "close",
      kind: "Close",
      title: "Take it outside",
      line: "What to keep with you.",
      steps: [
        { type: "checklist", title: "Your kite bag", lines: ["Spare string", "Tape for a torn sail"] },
        { type: "learned", title: "What you can do now" },
      ],
    },
  ],
  films: {
    "why-kites-fly": {
      title: "Why kites fly",
      cards: [
        { title: "Why kites fly", dark: true, say: "Why kites fly." },
        { title: "The wind does the work", body: "You only hold the string.", say: "The wind does the work. You only hold the string." },
      ],
    },
  },
};

type Card = NonNullable<CourseData["films"]>[string]["cards"][number];
const film = (title: string, says: string[]) => ({ title, cards: says.map((say, i): Card => (i === 0 ? { title, dark: true, say } : { title: `${title}, part ${i + 1}`, say })) });
const quiz = (q: string, right: string, wrong: string) => ({ type: "quiz" as const, title: `Check: ${q}`, questions: [{ q, options: [right, wrong], correct: 0, why: `${right}.` }] });

/** A draft: four films of 5, 7, 8 and 5 cards, no two lines the same, and none with a narration. */
export const kiteRepair: CourseData = {
  slug: "kite-repair",
  title: "Kite Repair",
  line: "Mend a kite with what is in the bag.",
  source: "Source: an invented course, written for the tests.",
  status: "draft",
  modules: [
    { key: "overview", kind: "Overview", title: "What breaks", line: "Three things break on a kite.", steps: [{ type: "watch", title: "What breaks", film: "kr-intro" }] },
    {
      key: "the-frame",
      kind: "Module 1",
      title: "The frame",
      line: "A snapped spar can be splinted.",
      skill: "Can splint a snapped spar",
      steps: [
        { type: "watch", title: "Splinting a spar", film: "kr-frame" },
        { type: "read", title: "The splint", html: "<p>Lay the splint along the break and bind it at both ends.</p>" },
        quiz("Where do you bind a splint?", "At both ends", "In the middle"),
      ],
    },
    {
      key: "the-string",
      kind: "Module 2",
      title: "The string",
      line: "Cut out a worn length and join the ends.",
      skill: "Can join a cut string",
      steps: [
        { type: "watch", title: "Joining a string", film: "kr-string" },
        { type: "read", title: "The knot", html: "<p>Use a knot that lies flat, and test it with a pull.</p>" },
        quiz("What do you do with a worn length?", "Cut it out", "Tape it"),
      ],
    },
    {
      key: "close",
      kind: "Close",
      title: "Back in the air",
      line: "Test it before you fly it.",
      steps: [
        { type: "watch", title: "The test flight", film: "kr-close" },
        { type: "checklist", title: "Before you fly", lines: ["The spar does not bend", "The knot holds"] },
        { type: "learned", title: "What you can do now" },
      ],
    },
  ],
  films: {
    "kr-intro": film("What breaks", ["What breaks on a kite.", "The frame can snap.", "The string can wear thin.", "The sail can tear.", "All three can be mended."]),
    "kr-string": film("The string", ["The string.", "Run it through your fingers.", "Feel for a thin place.", "Cut that length out.", "Lay the two ends side by side.", "Tie them flat.", "Then pull hard, twice."]),
    "kr-frame": film("The frame", ["The frame.", "Bend each spar gently.", "Listen for a crack.", "Find a splint as long as your hand.", "Lay it along the break.", "Bind one end.", "Bind the other end.", "It should not move."]),
    "kr-close": film("Back in the air", ["Back in the air.", "Start with a short string.", "Watch the tail.", "Let it out a little at a time.", "Bring it home before dark."]),
  },
};
