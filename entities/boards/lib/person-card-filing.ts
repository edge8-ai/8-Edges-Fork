// Filing a person's cards for the Edge8 connector: a new card, and finished
// PRs straight into Done. Split from person-cards.ts, which owns the gate
// these use (mayWork) and the person's board read; see its header for the
// rules both follow.
import { companyOs } from "@/kernel/data/supabase";
import { businessDate, saigonToday } from "@/kernel/config/dates";
import { bearCard, bearSubtasks } from "./bear-card";
import { DENIED, ensureMember, mergeCardMeta } from "./card-helpers";
import { DONE_STATUS } from "./card-stage";
import { currentSprintByBoard } from "./current-sprint";
import { actorOf, columnForStage, mayWork, nextCardCode, type CardPerson, type CardStage, type Column, type Sprint } from "./person-cards";
import { cleanTokens } from "./tokens";
import { TASK_PRIORITIES, type TaskPriority } from "./types";

/** The board, epic and sprint a new card names, checked to belong together. */
async function placement(p: CardPerson, boardId: string, epicId: string, sprintId: string | null, onDate: string) {
  if (!(await mayWork(p, boardId))) return { ok: false as const, error: DENIED };
  const [boardRes, epicRes, columnRes, sprintRes] = await Promise.all([
    companyOs.from("boards").select("id, name, slug, status, archived_at").eq("id", boardId).maybeSingle(),
    companyOs.from("epics").select("id, name, status").eq("id", epicId).eq("board_id", boardId).maybeSingle(),
    companyOs.from("board_columns").select("id, board_id, name, position, is_done, is_not_doing").eq("board_id", boardId),
    companyOs.from("sprints").select("id, board_id, name, status, starts_on, ends_on").eq("board_id", boardId),
  ]);
  if (boardRes.error || epicRes.error || columnRes.error || sprintRes.error) {
    return { ok: false as const, error: (boardRes.error ?? epicRes.error ?? columnRes.error ?? sprintRes.error)!.message };
  }
  const board = boardRes.data as { id: string; name: string; slug: string; status: string; archived_at: string | null } | null;
  if (!board || board.status !== "active" || board.archived_at) return { ok: false as const, error: DENIED };
  if (!epicRes.data || (epicRes.data as { status: string }).status !== "active") {
    return { ok: false as const, error: "That epic is not an active epic on this board. Pick one from my_board." };
  }
  const sprints = (sprintRes.data ?? []) as Sprint[];
  let sprint: Sprint | null = null;
  if (sprintId) {
    sprint = sprints.find((s) => s.id === sprintId) ?? null;
    if (!sprint) return { ok: false as const, error: "That sprint is not on this board." };
  } else {
    // The sprint the work happened in: the board's sprint holding that day,
    // active first, else any; the board's current sprint is the same question for today.
    const holding = sprints.filter((s) => (s.starts_on ?? "") <= onDate && onDate <= (s.ends_on ?? "9999-12-31"));
    sprint = currentSprintByBoard(holding, onDate).get(boardId) ?? holding.sort((a, b) => (b.starts_on ?? "").localeCompare(a.starts_on ?? ""))[0] ?? null;
  }
  return {
    ok: true as const,
    board,
    epic: epicRes.data as { id: string; name: string },
    columns: (columnRes.data ?? []) as Column[],
    sprint,
  };
}

function cleanPriority(p: string | undefined): TaskPriority {
  return TASK_PRIORITIES.includes(p as TaskPriority) ? (p as TaskPriority) : "p3";
}

export type NewCard = {
  boardId: string;
  epicId: string;
  title: string;
  description?: string | null;
  humanTokens: number;
  priority: string;
  dueDate?: string | null;
  sprintId?: string | null;
  stage?: CardStage;
  prUrl?: string | null;
};

/** What filing a card would write, without writing it: the preview. */
export async function planPersonCard(p: CardPerson, c: NewCard) {
  const placed = await placement(p, c.boardId, c.epicId, c.sprintId ?? null, saigonToday());
  if (!placed.ok) return placed;
  const stage = c.stage ?? "todo";
  const column = columnForStage(placed.columns, c.boardId, stage);
  if (!column) return { ok: false as const, error: `This board has no ${stage === "todo" ? "To do" : stage === "doing" ? "Doing" : "Done"} column.` };
  const tokens = cleanTokens(c.humanTokens);
  if (tokens === null || tokens <= 0) return { ok: false as const, error: "Give the card a Human Token estimate above zero." };
  const code = await nextCardCode(c.boardId, c.epicId);
  const bare = c.title.trim().replace(/^[A-Z][A-Z0-9]*\.\d+(\.\d+)?\s+/, "");
  return {
    ok: true as const,
    card: {
      code,
      title: code ? `${code} ${bare}` : bare,
      board: placed.board.name,
      boardSlug: placed.board.slug,
      epic: placed.epic.name,
      sprint: placed.sprint?.name ?? null,
      column: column.name,
      assignee: p.name,
      humanTokens: tokens,
      priority: cleanPriority(c.priority),
      due: c.dueDate || placed.sprint?.ends_on || null,
      description: c.description?.trim() || null,
      prUrl: c.prUrl?.trim() || null,
    },
    ids: { columnId: column.id, sprintId: placed.sprint?.id ?? null },
  };
}

/** Files the card the preview described, assigned to the person filing it. */
export async function filePersonCard(p: CardPerson, c: NewCard): Promise<{ ok: true; id: string; title: string; boardSlug: string } | { ok: false; error: string }> {
  const plan = await planPersonCard(p, c);
  if (!plan.ok) return plan;
  const { card, ids } = plan;
  const metadata = {
    ...mergeCardMeta({}, { assignedAt: true, prUrl: card.prUrl ?? undefined }).meta,
    ...(card.code ? { code: card.code } : {}),
  };
  const born = await bearCard({
    card: {
      board_id: c.boardId,
      board_column_id: ids.columnId,
      title: card.title,
      description: card.description,
      priority: card.priority,
      assignee_id: p.personId,
      epic_id: c.epicId,
      sprint_id: ids.sprintId,
      human_tokens: card.humanTokens,
      due_date: card.due,
      metadata: metadata as never,
    },
    actor: actorOf(p),
    logNote: "Filed from the Edge8 connector",
  });
  if (!born.ok) return { ok: false, error: born.error };
  const memberErr = await ensureMember(c.boardId, p.personId);
  if (memberErr) console.error("[boards/person-cards] board member", memberErr);
  return { ok: true, id: born.id, title: card.title, boardSlug: card.boardSlug };
}

export type ShippedPr = { url: string; number: number; title: string; mergedAt: string; humanTokens: number };
export type ShippedWork = { boardId: string; epicId: string; title: string; description?: string | null; prs: ShippedPr[] };

/** What filing finished work would write: one Done card, one done subtask per PR. */
export async function planShippedCard(p: CardPerson, w: ShippedWork) {
  if (w.prs.length === 0) return { ok: false as const, error: "Name at least one pull request." };
  const prs = [...w.prs].sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
  const last = prs[prs.length - 1];
  // The sprint the last PR merged in, by the Saigon calendar the sprints keep.
  const placed = await placement(p, w.boardId, w.epicId, null, businessDate(last.mergedAt));
  if (!placed.ok) return placed;
  const done = columnForStage(placed.columns, w.boardId, "done");
  if (!done) return { ok: false as const, error: "This board has no Done column." };
  const sized = prs.map((pr) => ({ ...pr, humanTokens: cleanTokens(pr.humanTokens) }));
  if (sized.some((pr) => pr.humanTokens === null || pr.humanTokens <= 0)) {
    return { ok: false as const, error: "Give every pull request a Human Token estimate above zero." };
  }
  const code = await nextCardCode(w.boardId, w.epicId);
  const bare = w.title.trim().replace(/^[A-Z][A-Z0-9]*\.\d+(\.\d+)?\s+/, "");
  const single = sized.length === 1;
  const total = cleanTokens(sized.reduce((s, pr) => s + (pr.humanTokens ?? 0), 0))!;
  return {
    ok: true as const,
    card: {
      code,
      title: code ? `${code}${single ? ` #${last.number}` : ""} ${bare}` : bare,
      board: placed.board.name,
      boardSlug: placed.board.slug,
      epic: placed.epic.name,
      sprint: placed.sprint?.name ?? null,
      column: done.name,
      assignee: p.name,
      humanTokens: total,
      finished: last.mergedAt,
      prUrl: last.url,
      description: w.description?.trim() || null,
      // One PR is the card itself; several are its subtasks, one each.
      subtasks: single
        ? []
        : sized.map((pr, i) => ({
            code: code ? `${code}.${i + 1}` : null,
            title: `${code ? `${code}.${i + 1} ` : ""}#${pr.number} ${pr.title}`,
            prUrl: pr.url,
            humanTokens: pr.humanTokens!,
            finished: pr.mergedAt,
          })),
    },
    ids: { columnId: done.id, sprintId: placed.sprint?.id ?? null },
  };
}

/** Files the finished work the preview described, straight into Done. */
export async function fileShippedCard(p: CardPerson, w: ShippedWork): Promise<{ ok: true; id: string; title: string; boardSlug: string } | { ok: false; error: string }> {
  const plan = await planShippedCard(p, w);
  if (!plan.ok) return plan;
  const { card, ids } = plan;
  const meta = (code: string | null, prUrl: string) => ({
    ...mergeCardMeta({}, { assignedAt: true, prUrl }).meta,
    ...(code ? { code } : {}),
  });
  const born = await bearCard({
    card: {
      board_id: w.boardId,
      board_column_id: ids.columnId,
      title: card.title,
      description: card.description,
      priority: "p3",
      assignee_id: p.personId,
      epic_id: w.epicId,
      sprint_id: ids.sprintId,
      human_tokens: card.humanTokens,
      due_date: businessDate(card.finished),
      metadata: meta(card.code, card.prUrl) as never,
    },
    actor: actorOf(p),
    logNote: "Shipped work filed from the Edge8 connector",
    completedAt: card.finished,
  });
  if (!born.ok) return { ok: false, error: born.error };
  for (const s of card.subtasks) {
    const { error } = await bearSubtasks({
      parent_task_id: born.id,
      board_id: w.boardId,
      title: s.title,
      status: DONE_STATUS,
      completed_at: s.finished,
      priority: "p3",
      assignee_id: p.personId,
      created_by: p.personId,
      epic_id: w.epicId,
      sprint_id: ids.sprintId,
      human_tokens: s.humanTokens,
      due_date: businessDate(s.finished),
      metadata: meta(s.code, s.prUrl) as never,
    });
    if (error) return { ok: false, error: `Card ${card.title} filed, but a subtask could not be: ${error.message}` };
  }
  const memberErr = await ensureMember(w.boardId, p.personId);
  if (memberErr) console.error("[boards/person-cards] board member", memberErr);
  return { ok: true, id: born.id, title: card.title, boardSlug: card.boardSlug };
}
