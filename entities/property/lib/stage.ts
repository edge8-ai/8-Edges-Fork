// Where a task is up to: how many of its steps are ticked, and the next one to do, from the property
// system's own checklist. With nothing ticked, "next" would be a checklist's first step however old
// the task is, so the line says that instead. Each task carries its own checklist, so steps are found
// by their place within one task. Pure; data/stage.ts reads.

export type StageStep = { taskId: string; rank: number | null; name: string | null; done: boolean };

/**
 * One task's line. A step left open before the last tick usually did not apply, so the next step is
 * the first one after it. When the last step is ticked and an earlier one is not, it says that,
 * never that everything is done. `system` is the property system's name.
 */
export function stageLine(steps: readonly StageStep[], system: string): string | null {
  const all = [...steps].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  if (all.length === 0) return null;
  const ticked = all.filter((s) => s.done).length;
  if (ticked === 0) return `No steps ticked in ${system} (0 of ${all.length})`;
  const of = `${ticked} of ${all.length} ticked`;
  const open = all.length - ticked;
  if (open === 0) return `${of} · every step ticked`;
  const after = all.slice(all.findLastIndex((s) => s.done) + 1);
  if (after.length === 0) return `${of} · the last step is ticked, ${open === 1 ? "1 earlier step isn't" : `${open} earlier steps aren't`}`;
  const next = after.find((s) => s.name);
  return next ? `${of} · Next: ${next.name}` : of;
}
