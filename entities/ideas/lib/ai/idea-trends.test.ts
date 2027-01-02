import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The material and the ref mapping are pure; the model is a spy.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const create = vi.hoisted(() => vi.fn());
vi.mock("@/kernel/ai/gateway", () => ({ aiSite: () => ({ model: "m", clientIfConfigured: () => ({ messages: { create } }) }) }));

import { fromRefs, generateIdeaTrends, materialLine } from "./idea-trends";

describe("materialLine (W.189)", () => {
  it("names the spark and its author by ref, never by id or name", () => {
    const row = { id: "uuid-1", kind: "learning", person_id: "person-uuid", title: "Fix the process first", office: "operations", takeaway: "Then decide what the AI does.", problem: null };
    expect(materialLine("s3", "p2", row)).toBe("- s3 by p2 [learning, operations] Fix the process first — Then decide what the AI does.");
  });
});

describe("fromRefs (W.189)", () => {
  it("maps refs back to ids and drops refs the model was not given", () => {
    const idOf = new Map([
      ["s1", "id-1"],
      ["s2", "id-2"],
    ]);
    const [t] = fromRefs(
      [{ kind: "build", title: "T", gist: "G", ideaIds: ["s1", " s2 ", "s9"], relatedIds: ["s9"], repeats: [{ ideaIds: ["s1", "s2"], label: "Same ask" }] }],
      idOf,
    );
    expect(t.ideaIds).toEqual(["id-1", "id-2"]);
    expect(t.relatedIds).toEqual([]);
    expect(t.repeats).toEqual([{ ideaIds: ["id-1", "id-2"], label: "Same ask" }]);
  });
});

describe("generateIdeaTrends", () => {
  const sparks = ["a", "b", "c", "d"].map((id, i) => ({ id, kind: "build", person_id: `person-${i}`, title: `Spark ${id}`, office: null, takeaway: null, problem: null }));
  const themes = [{ kind: "build", title: "T", gist: "G", ideaIds: ["s1", "s2"], relatedIds: [], repeats: [] }];

  beforeEach(() => {
    resetFake();
    create.mockReset();
    script("ideas", { data: sparks });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // With no effort set the model reasoned until its cap ran out and answered
  // nothing, every morning from 31 Oct to 26 Dec 2026. Low effort still takes up
  // to 12,000 tokens, so the effort, the cap and the timeout only work together.
  it("asks for low effort, a cap the reasoning fits in, and the time to reach it", async () => {
    create.mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ themes }) }] });

    const out = await generateIdeaTrends();

    expect(out?.themes.map((t) => t.ideaIds)).toEqual([["a", "b"]]);
    const [body, options] = create.mock.calls[0];
    expect(body.output_config.effort).toBe("low");
    expect(body.max_tokens).toBe(24_000);
    expect(options).toEqual({ timeout: 280_000 });
  });

  it("returns nothing when the reply was cut off", async () => {
    create.mockResolvedValue({ stop_reason: "max_tokens", content: [], usage: { output_tokens: 24_000 } });

    expect(await generateIdeaTrends()).toBeNull();
  });
});
