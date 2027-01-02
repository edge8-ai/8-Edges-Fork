import { beforeEach, describe, expect, it, vi } from "vitest";

// What writeCardWords does with the model's answers: a set goes out only when
// the code's checks and the editor both pass it, and a retry sees its last
// answer. The model and the database are the outside world here.
const POST = "Many of the simplest uses were rated low value. The tool was never the problem.";
const model = vi.hoisted(() => ({ answers: [] as unknown[], asked: [] as { prompt: string; content: string }[] }));
vi.mock("@/kernel/ai/gateway", () => ({
  aiSite: () => ({
    model: "test-model",
    clientIfConfigured: () => ({
      messages: {
        create: async (p: { prompt: { name: string }; messages: { content: string }[] }) => {
          model.asked.push({ prompt: p.prompt.name, content: p.messages[0].content });
          return { content: [{ type: "text", text: JSON.stringify(model.answers.shift()) }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };
        },
      },
    }),
  }),
}));
vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "p", title: "T", channel: "twitter", brand_id: "b", copy_md: POST }, error: null }) }) }) }) },
}));
vi.mock("@/entities/campaigns/lib/brand-profiles", () => ({ getBrandProfile: async () => ({ brandSlug: "edge8", brandName: "Edge8" }) }));

import { writeCardWords } from "./card-words";

const set = (headline: string) => ({ slides: [{ role: "hook", arrangement: "headline", why: "w", headline }] });
const clean = { faults: [] };
const asked = () => model.asked.map((a) => a.prompt);

beforeEach(() => {
  model.answers = [];
  model.asked = [];
});

describe("writeCardWords", () => {
  it("sends the editor's fault back with the answer it is about, and keeps the corrected set", async () => {
    const fault = { faults: [{ image: 1, line: "Simple uses were rated low value", fault: "The post says many, not all." }] };
    model.answers = [set("Simple uses were rated low value"), fault, set("Many simple uses were rated low value"), clean];
    const r = await writeCardWords("p");
    expect(r.ok && r.set.slides[0].words.headline).toBe("Many simple uses were rated low value");
    expect(asked()).toEqual(["card-words", "card-words/review", "card-words", "card-words/review"]);
    expect(model.asked[2].content).toContain('"headline":"Simple uses were rated low value"');
    expect(model.asked[2].content).toContain("The post says many, not all.");
  });

  it("does not pay for the editor while the code's own checks fail, and gives up after three tries", async () => {
    model.answers = [set("never the problem"), set("never the problem"), set("never the problem")];
    expect(await writeCardWords("p")).toEqual({ ok: false, error: expect.stringMatching(/after 3 tries: .*small letter/) });
    expect(asked()).toEqual(["card-words", "card-words", "card-words"]);
  });
});
