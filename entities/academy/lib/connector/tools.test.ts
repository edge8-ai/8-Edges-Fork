import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("../course/rows-in-memory").memoryStore> }));
vi.mock("../../data/course-store", async () => {
  kept.store = (await import("../course/rows-in-memory")).memoryStore();
  return kept.store.module;
});

import { kiteRepair } from "../course/__fixtures__/courses";
import { seenOf } from "../course/rows";
import { connectorTools } from "./tools";

const tools = connectorTools({ personId: "00000000-0000-4000-8000-000000000001", origin: "http://academy.test" });
type Schema = { properties: Record<string, { items?: Schema }>; required: string[] };

/** The names a zod object takes, and the ones a call may not leave out. */
const takes = (input: unknown) => {
  const shape = (input as z.ZodObject<z.ZodRawShape>).shape;
  // `value` is z.unknown(), which zod calls optional: the tool itself refuses a change without one.
  return { names: Object.keys(shape), needed: Object.entries(shape).filter(([name, field]) => name === "value" || !field.isOptional()).map(([name]) => name) };
};

beforeEach(() => kept.store.reset());

describe("what each tool says it takes", () => {
  it("is what its check takes, name for name", () => {
    for (const tool of tools) {
      const said = tool.inputJsonSchema as Schema;
      const { names, needed } = takes(tool.input);
      expect(Object.keys(said.properties), tool.name).toEqual(names);
      expect(said.required, tool.name).toEqual(needed);
    }
  });

  it("holds for one change of change_draft too", () => {
    const tool = tools.find((t) => t.name === "change_draft")!;
    const change = (tool.input as unknown as z.ZodObject<{ changes: z.ZodArray<z.ZodTypeAny> }>).shape.changes.element;
    const said = (tool.inputJsonSchema as Schema).properties.changes.items!;
    expect(Object.keys(said.properties)).toEqual(takes(change).names);
    expect(said.required).toEqual(takes(change).needed);
  });
});

describe("a course that keeps changing under a save", () => {
  it("is refused in words the person can be told, not as a failure of the app", async () => {
    const run = (name: string, input: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(input);
    await run("save_draft", { course: { ...structuredClone(kiteRepair), slug: "sample-course" } });
    const table = kept.store.table();
    let n = 0;
    const meddle = async () => {
      const stored = (await table.one("sample-course"))!;
      await table.put({ ...stored, draft_at: `2026-03-04T05:00:0${++n}.000Z` }, seenOf(stored));
      table.beforeNextWrite(meddle);
    };
    table.beforeNextWrite(meddle);
    const answer = await run("change_draft", { slug: "sample-course", changes: [{ part: "details", value: { line: "Another line." } }] });
    expect(answer).toMatchObject({ isError: true, text: expect.stringContaining("Nothing was saved: try again.") });
  });
});
