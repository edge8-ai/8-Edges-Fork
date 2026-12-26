// How a course is written, as get_course_guide hands it to the client's AI: the
// format schema.ts checks, the HTML check.ts allows, and how to write for a
// learner. A change to either file's rules is a change here too.
export const COURSE_GUIDE = `# Course guide: how a course is written

A course is one JSON object. save_draft checks it against every rule below and
saves nothing if it fails, saying what to fix. If the Academy already has a
published course, read one with get_course before writing your own.

## The course

\`\`\`json
{
  "slug": "opening-the-shop",
  "title": "Opening the Shop",
  "line": "One line for the course card: what the learner will be able to do.",
  "source": "Source: <document title> (<date>), <document title> (<date>). <Anything the person told you, and who>.",
  "modules": [ ... ],
  "films": { ... }
}
\`\`\`

- \`slug\`: lower case words joined by dashes. It is the course's address.
  Never change it once a course exists.
- \`title\`: the company's own name for the subject.
- \`source\`: every document the course draws on, with its date. A learner sees
  it; it is how anyone checks a sentence later.

## Modules

\`\`\`json
{ "key": "before-you-unlock", "kind": "Module 1", "title": "Before you unlock",
  "line": "What to check from the street.",
  "skill": "Can open the shop safely",
  "steps": [ ... ] }
\`\`\`

- A course has an \`Overview\` first (\`kind: "Overview"\`, no \`skill\`), then
  three to six modules (\`kind: "Module 1"\`, …), then a \`Close\` (\`kind:
  "Close"\`, no skill) with a checklist and a \`learned\` step.
- \`key\`: lower case, dashes, unique in the course. Progress is kept under it:
  never rename a key once the course is live.
- \`skill\`: what the learner can now do, starting with a verb ("Can …",
  "Knows …"). Only modules with a skill count towards progress, and each one
  must have a quiz.
- \`line\`: one sentence, shown under the module title.

## Steps

A module is a list of steps, shown one at a time, in this usual order:
watch, read, quiz. Every step must be done for the module to be done, unless
it says \`"required": false\`.

### watch

\`\`\`json
{ "type": "watch", "title": "Why the first ten minutes matter", "film": "first-ten-minutes", "note": "Motion graphic with narration, made from <document>." }
{ "type": "watch", "title": "Walking the floor", "video": "walkthrough.mp4", "note": "The company's own video, 4 minutes." }
{ "type": "watch", "title": "The full recording", "pending": true, "note": "The recording of <session>, to be hosted." }
\`\`\`

Exactly one of \`film\` (one of this course's films), \`video\` (a file already in
the app) or \`pending\` (a video the company has but that is not ready). A
module does not need a watch step.

### read: the notes

\`\`\`json
{ "type": "read", "title": "What to check", "html": "<h3>…</h3><ul><li>…</li></ul>" }
\`\`\`

The notes are HTML, limited to what the course screens style:

| Use | HTML |
|---|---|
| A heading inside the notes | \`<h3>\` |
| Paragraphs, lists | \`<p>\`, \`<ul>\`, \`<ol>\`, \`<li>\`, \`<b>\`, \`<i>\`, \`<br>\` |
| Two or more cards side by side | \`<div class="two"><div class="card"><h4>Title</h4><p>…</p></div>…</div>\` |
| A card variant | \`class="card dark"\` (strong), \`class="card soft"\` (quiet) |
| A numbered card | \`<div class="card dark"><div class="num">1</div><h4>…</h4><q>"…"</q></div>\` |
| The one thing to remember | \`<p class="callout">…</p>\` |
| A quoted line someone says | \`<q>"…"</q>\` |
| What someone says and what you say back | \`<div class="says"><b>"What they say"</b><span>"What you say"</span></div>\` |
| A table | \`<table><tr><th>…</th><th class="n">Number</th></tr><tr><td>…</td><td class="n">…</td></tr></table>\` (\`n\` right-aligns numbers) |
| A quiet aside, like who said it | \`<p class="muted">…</p>\` |
| The list of the course's modules | \`<ul id="modlist"></ul>\`, which the screen fills in |

No links, pictures, styles or scripts. Close every tag you open. Keep a read
step to what a learner takes in at one sitting: two or three \`<h3>\` sections.

Write for someone on a busy day: short sentences, the action first, the
company's own words where it has them, and its own spelling.

### quiz

\`\`\`json
{ "type": "quiz", "title": "Check: before you open", "brief": "Optional scene, shown above the questions.",
  "questions": [
    { "q": "…?", "options": ["right", "wrong", "wrong"], "correct": 0, "why": "Why the right answer is right, in the material's words." },
    { "open": true, "q": "Write what you would say to …", "rubric": ["What a good answer has", "…"] }
  ] }
\`\`\`

- Four to six questions a quiz. Mostly multiple choice, two to four options.
  At most one open question, last.
- Ask about what the learner does or says in the job, not about wording. A
  question is a situation from the job wherever the material allows.
- Wrong options are things people really do wrong, not jokes.
- \`why\` is shown after every answer: it teaches, so it says the rule, not just
  "B is correct". It must come from the material.
- Vary where the right answer sits (\`correct\` is the 0-based position).
- An open question's \`rubric\` is three to five things a good answer has. It
  is shown to the learner after they write; nobody marks it.

### checklist

\`\`\`json
{ "type": "checklist", "title": "Your opening checklist", "lines": ["…", "…"] }
\`\`\`

Lines to keep and tick on the job, each one action. Usually in the Close.

### learned

\`\`\`json
{ "type": "learned", "title": "What you can do now" }
\`\`\`

Shows every module's skill, ticked as each is done. Last step of the Close.

## Films

A course's own films are cards of words, one after another, in step with a
narration. They are made from the course's \`films\`:

\`\`\`json
"films": {
  "first-ten-minutes": {
    "title": "Why the first ten minutes matter",
    "cards": [
      { "title": "The first ten minutes", "body": "One line under the title.", "dark": true, "say": "What the narrator says while the title shows." },
      { "title": "Three things to check", "body": "Door, lights, till.", "icon": "ticks", "say": "…" },
      { "title": "…", "body": "…", "say": "…" }
    ]
  }
}
\`\`\`

- Three to eight cards; the first is the title card, \`"dark": true\`.
- \`title\`: a few words, large on screen. \`body\`: one short line under it.
- \`say\`: one or two spoken sentences, about 5 to 10 seconds. Written to be
  heard: plain words, no brackets, numbers as people say them.
- \`icon\` (optional): \`ticks\`, three ticks in a column.
- The film's id (its key in \`films\`) is lower case with dashes.
- A film is shown by a watch step: \`{ "type": "watch", "film": "first-ten-minutes", … }\`.

Without narration each card shows for 5 seconds, so keep a card's words short
enough to read in that time: a title of a few words and one line under it.

## Narration

A film is silent until its words are read out. voice_films does that: it
reads each card's \`say\` exactly as written, always in the same voice, and
fills in the film's \`audio\` in the draft.

- Never write \`audio\` yourself, and never change it. When you send a film
  again that has one (change_draft), send its \`audio\` back as you read it.
- Call voice_films yourself, without being asked, straight after save_draft
  or change_draft leaves a film without a voice (their answer lists
  \`filmsWithoutVoice\`). The person expects the films to speak when they
  open the draft. Lines that did not change are never read again, so a later
  change to the words costs little.
- It works in rounds, because the voice service reads five lines a minute.
  While its answer says \`done: false\`, call it again, until \`done\` is
  true. A course of forty lines takes about eight minutes: tell the person it
  is under way.
- After a \`say\` line changes, that film's narration is out of date:
  review_draft and publish_draft warn of it. Call voice_films again; only the
  changed lines are read.
- The person listens in the draft (the lookThrough address, in their own
  browser) before they say to publish.

## What the connector cannot do

- **Files.** It cannot add a video or a picture. Leave \`video\` out, and
  use \`"pending": true\` for a video the company has but that is not in the
  app yet. The one file it makes is a film's narration, through voice_films.
- **status.** Do not set it: a saved course is a draft, and publish_draft
  makes it live.
- **slug.** It is the course's address, and it never changes once the course
  exists.
`;
