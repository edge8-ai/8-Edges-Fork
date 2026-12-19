import { describe, expect, it } from "vitest";
import {
  LEARNING_LABELS,
  MAX_LEARNED_ITEMS,
  MAX_LEARNING_CHARS,
  learningLanguage,
  learningSection,
  shapeLearning,
  withLearningSection,
  type LearningNotes,
} from "./learning-notes";
import { coachingSummaryOutput } from "./prompts";
import { COACHING_PREP_PROMPT } from "./ai.prompt";

const EMPTY: LearningNotes = { member_learned: [], coach_learned: [], learn_together: "", try_before_next: "" };

const FULL: LearningNotes = {
  member_learned: ["You learned the client reads the release notes before the demo."],
  coach_learned: ["I learned the QA lead wants smaller pull requests."],
  learn_together: "How the client's on-call rota works.",
  try_before_next: "Pair with the client's QA lead on one release.",
};

describe("shapeLearning", () => {
  it("trims, strips the model's own bullets, collapses spaces and drops empty lines", () => {
    const shaped = shapeLearning({
      member_learned: ["  - First   thing. ", "", "  ", "2) Second thing."],
      coach_learned: ["* Mine."],
      learn_together: "  Together.  ",
      try_before_next: "\n",
    });
    expect(shaped).toEqual({
      member_learned: ["First thing.", "Second thing."],
      coach_learned: ["Mine."],
      learn_together: "Together.",
      try_before_next: "",
    });
  });

  it("drops a repeated line, whatever its case", () => {
    expect(shapeLearning({ ...EMPTY, member_learned: ["Same.", "same.", "Other."] }).member_learned).toEqual(["Same.", "Other."]);
  });

  it("keeps at most MAX_LEARNED_ITEMS per side", () => {
    const many = Array.from({ length: MAX_LEARNED_ITEMS + 3 }, (_, i) => `Item ${i}.`);
    expect(shapeLearning({ ...EMPTY, coach_learned: many }).coach_learned).toHaveLength(MAX_LEARNED_ITEMS);
  });

  it("clips an overlong line rather than dropping it", () => {
    const line = shapeLearning({ ...EMPTY, try_before_next: "x".repeat(MAX_LEARNING_CHARS + 50) }).try_before_next;
    expect(line).toHaveLength(MAX_LEARNING_CHARS);
    expect(line.endsWith("…")).toBe(true);
  });
});

describe("learningSection", () => {
  it("renders all four parts under the English headings", () => {
    const l = LEARNING_LABELS.en;
    expect(learningSection(FULL, "en")).toBe(
      [
        `## ${l.heading}`,
        "",
        `**${l.member}**`,
        "- You learned the client reads the release notes before the demo.",
        "",
        `**${l.coach}**`,
        "- I learned the QA lead wants smaller pull requests.",
        "",
        `**${l.together}:** How the client's on-call rota works.`,
        "",
        `**${l.tryNext}:** Pair with the client's QA lead on one release.`,
      ].join("\n"),
    );
  });

  it("uses the Vietnamese headings for a Vietnamese recap", () => {
    const section = learningSection(FULL, "vi");
    const l = LEARNING_LABELS.vi;
    expect(section.startsWith(`## ${l.heading}\n`)).toBe(true);
    expect(section).toContain(`**${l.tryNext}:**`);
    expect(section).not.toContain(LEARNING_LABELS.en.heading);
  });

  it("leaves out a part with nothing in it", () => {
    const section = learningSection({ ...EMPTY, try_before_next: "Run the retro." }, "en");
    expect(section).toBe(`## ${LEARNING_LABELS.en.heading}\n\n**${LEARNING_LABELS.en.tryNext}:** Run the retro.`);
  });

  it("is empty when the 1-1 named nothing", () => {
    expect(learningSection(EMPTY, "en")).toBe("");
    expect(learningSection({ ...EMPTY, member_learned: [" "] }, "vi")).toBe("");
  });
});

describe("withLearningSection", () => {
  it("closes the shared recap with the section", () => {
    const out = withLearningSection("## What we covered\nThe release.\n\n", FULL, "en");
    expect(out.startsWith("## What we covered\nThe release.\n\n## What we learned\n")).toBe(true);
  });

  it("leaves the recap untouched when there is nothing to add", () => {
    expect(withLearningSection("## What we covered\n", EMPTY, "en")).toBe("## What we covered\n");
  });
});

describe("learningLanguage", () => {
  it("follows the coach's pinned language over what the model reports", () => {
    expect(learningLanguage("vi", "en")).toBe("vi");
    expect(learningLanguage("en", "vi")).toBe("en");
  });

  it("follows the model when no language is pinned", () => {
    expect(learningLanguage(null, "vi")).toBe("vi");
  });
});

describe("the summary's model output", () => {
  const reply = {
    summary_markdown: "Private.",
    shared_summary_markdown: "Shared.",
    mode_split_estimate: { coach: 80, mentor: 15, direct: 5 },
    commitments: [],
    shared_language: "en",
    learning: FULL,
    // The coach-only goal draft (T2.134) is its own field; "no clear goal" is
    // the answer that leaves the recap and the notes exactly as they are.
    goal_draft: {
      outcome: "no_clear_goal",
      kind: null,
      update_of: null,
      title: null,
      description_markdown: null,
      metric_unit: null,
      start_value: null,
      target_value: null,
      due_date: null,
      evidence: [],
    },
  };

  it("parses a reply that carries the learning notes", () => {
    const parsed = coachingSummaryOutput.parse(reply);
    expect(parsed.learning).toEqual(FULL);
    expect(parsed.shared_language).toBe("en");
  });

  it("rejects a reply without them, so a run that skipped learning fails rather than saving a recap without it", () => {
    expect(coachingSummaryOutput.safeParse({ ...reply, learning: undefined }).success).toBe(false);
    expect(coachingSummaryOutput.safeParse({ ...reply, shared_language: "fr" }).success).toBe(false);
  });
});

// The prep prompt names the section's heading in both languages so the next
// 1-1 opens on how the try went. It imports nothing, so the headings are typed
// twice; this keeps the two copies the same.
describe("the prep prompt", () => {
  it("names the learning section by the headings the recap is written with", () => {
    expect(COACHING_PREP_PROMPT.system).toContain(`"${LEARNING_LABELS.en.heading}"`);
    expect(COACHING_PREP_PROMPT.system).toContain(`"${LEARNING_LABELS.vi.heading}"`);
  });
});
