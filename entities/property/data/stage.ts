import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { stageLine, type StageStep } from "../lib/stage";
import { propertyDb } from "./db";

/**
 * The task a move-out is worked in: the one open vacate task for that tenant on that unit. With none,
 * or more than one, there is no line: another tenant's task on the same unit would describe somebody
 * else's move.
 */
async function vacateTasks(tenancyIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (tenancyIds.length === 0) return out;
  const [limits] = mustRows(await propertyDb.from("property_limits").select("vacate_task_summary").limit(1), "[property] what a vacate task is called") as { vacate_task_summary: string | null }[];
  const summary = limits?.vacate_task_summary;
  if (!summary) return out;
  const vacates = await mustPagesIn<{ tenancy_id: string; unit_id: string | null; contact_id: string | null }>(tenancyIds, "[property] the move-outs on screen", (slice, from, to) =>
    propertyDb.from("property_vacates").select("tenancy_id, unit_id, contact_id").in("tenancy_id", slice).order("tenancy_id").range(from, to),
  );
  const units = [...new Set(vacates.flatMap((v) => v.unit_id ?? []))];
  const tasks = await mustPagesIn<{ id: string; unit_id: string; contact_id: string | null }>(units, "[property] their open vacate tasks", (slice, from, to) =>
    propertyDb.from("property_tasks").select("id, unit_id, contact_id").in("unit_id", slice).is("gone_at", null).is("closed_at", null).ilike("summary", summary).order("id").range(from, to),
  );
  for (const v of vacates) {
    const mine = v.contact_id === null ? [] : tasks.filter((t) => t.unit_id === v.unit_id && t.contact_id === v.contact_id);
    if (mine.length === 1) out.set(v.tenancy_id, mine[0].id);
  }
  return out;
}

/** The line under each task and move-out on screen, by item id. Everything else has none. */
export async function readStageLines(items: readonly { id: string; kind: string; sourceId: string }[], system: string): Promise<Map<string, string>> {
  const vacates = await vacateTasks(items.filter((i) => i.kind === "vacate").map((i) => i.sourceId));
  const taskOfItem = new Map(
    items.flatMap((i) => {
      const taskId = i.kind === "task" ? i.sourceId : i.kind === "vacate" ? vacates.get(i.sourceId) : undefined;
      return taskId ? [[i.id, taskId] as const] : [];
    }),
  );
  const rows = await mustPagesIn<{ task_id: string; rank: number | null; name: string | null; done: boolean }>([...new Set(taskOfItem.values())], "[property] the tasks' steps", (slice, from, to) =>
    propertyDb.from("property_steps").select("task_id, rank, name, done").in("task_id", slice).order("task_id").order("rank").order("name").range(from, to),
  );
  const byTask = new Map<string, StageStep[]>();
  for (const r of rows) byTask.set(r.task_id, [...(byTask.get(r.task_id) ?? []), { taskId: r.task_id, rank: r.rank, name: r.name, done: r.done }]);
  const out = new Map<string, string>();
  for (const [itemId, taskId] of taskOfItem) {
    const line = stageLine(byTask.get(taskId) ?? [], system);
    if (line) out.set(itemId, line);
  }
  return out;
}
