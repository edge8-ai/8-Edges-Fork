// One person's own cards, for a caller with no browser session: the Edge8
// connector (entities/mcp/lib/workboard-tools.ts), which runs a person's board
// routine from Claude. Read what is open, mark it Doing or Done, file a new card,
// and file finished PRs straight into Done.
//
// THE GATE. The board's cookie gate (boardMutation, boardActorFor) reads the
// session, and a connector call has none: it has a person resolved from its
// bearer token. So this module takes that person and asks the same question
// boardActorFor asks: an admin acts on any board, anyone else only on a board
// they are a member of (isBoardMember). On top of that a move touches only the
// person's OWN cards, and a card filed here is always assigned to them. A card
// out of reach and a card that does not exist answer the same DENIED, as
// boardMutation does.
//
// THE WRITES are the board's own: a new card is born through bearCard and a
// move lands through landCard, so the position, the status, the stage log, the
// audit row and the events are what a drag or the New card form would produce.
//
// Not "use server": nothing a browser can reach calls this. The connector's
// route resolves the person from the token and never from tool input.
import { companyOs } from "@/kernel/data/supabase";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { businessDate, saigonToday } from "@/kernel/config/dates";
import { selectCompanies } from "@/kernel/identity/reads";
import { isBoardMember, memberBoardIds, type BoardActor } from "./access";
import { bearCard, bearSubtasks } from "./bear-card";
import { DENIED, ensureMember, mergeCardMeta } from "./card-helpers";
import { OPEN_STATUS, DONE_STATUS } from "./card-stage";
import { currentSprintByBoard, type SprintSpan } from "./current-sprint";
import { landCard, type CardMoveOutcome } from "./land-card";
import { cleanTokens } from "./tokens";
import { TASK_PRIORITIES, type TaskPriority } from "./types";

/** The person a connector call acts for, from its bearer token, never from input. */
export type CardPerson = { personId: string; teamMemberId: string; name: string; isAdmin: boolean };

/** Where a card stands, in the words of the routine: Doing, To do or Done. */
export type CardStage = "doing" | "todo" | "done";

export type Column = { id: string; board_id: string; name: string; position: number; is_done: boolean; is_not_doing: boolean };
export type Sprint = SprintSpan & { board_id: string; name: string };

const CARD_COLUMNS =
  "id, title, board_id, board_column_id, epic_id, sprint_id, priority, due_date, human_tokens, metadata";

type OpenCard = {
  id: string;
  title: string;
  board_id: string;
  board_column_id: string | null;
  epic_id: string | null;
  sprint_id: string | null;
  priority: string;
  due_date: string | null;
  human_tokens: number | null;
  metadata: Record<string, unknown> | null;
};

export function actorOf(p: CardPerson): BoardActor {
  return { label: p.name, personId: p.personId, isAdmin: p.isAdmin };
}

export async function mayWork(p: CardPerson, boardId: string): Promise<boolean> {
  return p.isAdmin || isBoardMember(boardId, p.personId, p.teamMemberId);
}

/**
 * The stage a column stands for. Done and Not Doing by their flags; among the
 * open columns, one named "Doing" (or "In progress") is Doing and the rest are
 * To do, which is how the Workboard's default columns read.
 */
export function stageOfNamedColumn(c: Pick<Column, "name" | "is_done" | "is_not_doing">): CardStage | "not_doing" {
  if (c.is_done) return "done";
  if (c.is_not_doing) return "not_doing";
  return /^(doing|in progress)$/i.test(c.name.trim()) ? "doing" : "todo";
}

/** The first column on a board that stands for a stage, by position. */
export function columnForStage(columns: readonly Column[], boardId: string, stage: CardStage): Column | null {
  return (
    columns
      .filter((c) => c.board_id === boardId && stageOfNamedColumn(c) === stage)
      .sort((a, b) => a.position - b.position)[0] ?? null
  );
}

/** The boards a person may work, as ids; every active board for an admin. */
async function workableBoardIds(p: CardPerson): Promise<string[]> {
  if (!p.isAdmin) return memberBoardIds(p.personId, p.teamMemberId);
  const rows = mustRows(
    await companyOs.from("boards").select("id").eq("status", "active").is("archived_at", null),
    "[boards/person-cards] boards",
  );
  return rows.map((r) => r.id);
}

/**
 * The person's open top-level cards on the boards they may work, each with its
 * stage, and every one of those boards with its client, open epics, columns
 * and current sprint: what the routine lists, and what a new card is filed
 * against. A failed read throws: "you have no cards" would be a wrong answer.
 */
export async function personBoard(p: CardPerson) {
  const boardIds = await workableBoardIds(p);
  if (boardIds.length === 0) return { cards: [], boards: [] };
  const what = "[boards/person-cards]";
  const [cards, boards, columns, epics, sprints] = await Promise.all([
    mustPagesIn<OpenCard>(boardIds, `${what} tasks`, (slice, from, to) =>
      companyOs
        .from("tasks")
        .select(CARD_COLUMNS)
        .eq("assignee_id", p.personId)
        .eq("status", OPEN_STATUS)
        .is("parent_task_id", null)
        .is("archived_at", null)
        .in("board_id", slice)
        .order("id")
        .range(from, to),
    ),
    mustPagesIn<{ id: string; name: string; slug: string; client_company_id: string | null }>(boardIds, `${what} boards`, (slice, from, to) =>
      companyOs.from("boards").select("id, name, slug, client_company_id").in("id", slice).is("archived_at", null).order("id").range(from, to),
    ),
    mustPagesIn<Column>(boardIds, `${what} board_columns`, (slice, from, to) =>
      companyOs.from("board_columns").select("id, board_id, name, position, is_done, is_not_doing").in("board_id", slice).order("id").range(from, to),
    ),
    mustPagesIn<{ id: string; board_id: string; name: string; status: string }>(boardIds, `${what} epics`, (slice, from, to) =>
      companyOs.from("epics").select("id, board_id, name, status, sort_order").in("board_id", slice).order("id").range(from, to),
    ),
    mustPagesIn<Sprint>(boardIds, `${what} sprints`, (slice, from, to) =>
      companyOs.from("sprints").select("id, board_id, name, status, starts_on, ends_on").in("board_id", slice).order("id").range(from, to),
    ),
  ]);
  const clientIds = [...new Set(boards.map((b) => b.client_company_id).filter((id): id is string => id !== null))];
  const clients = await mustPagesIn<{ id: string; name: string }>(clientIds, `${what} companies`, (slice, from, to) =>
    selectCompanies("id, name").in("id", slice).order("id").range(from, to),
  );
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const current = currentSprintByBoard(sprints, saigonToday());
  const boardById = new Map(boards.map((b) => [b.id, b]));
  const columnById = new Map(columns.map((c) => [c.id, c]));
  const epicName = new Map(epics.map((e) => [e.id, e.name]));
  const sprintName = new Map(sprints.map((s) => [s.id, s.name]));

  const outCards = cards.flatMap((c) => {
    const board = boardById.get(c.board_id);
    if (!board) return [];
    const col = c.board_column_id ? columnById.get(c.board_column_id) : undefined;
    const stage = col ? stageOfNamedColumn(col) : "todo";
    if (stage === "done" || stage === "not_doing") return [];
    return [
      {
        id: c.id,
        code: typeof c.metadata?.code === "string" ? c.metadata.code : null,
        title: c.title,
        stage,
        column: col?.name ?? null,
        board: board.name,
        boardSlug: board.slug,
        client: board.client_company_id ? (clientName.get(board.client_company_id) ?? null) : null,
        epic: c.epic_id ? (epicName.get(c.epic_id) ?? null) : null,
        sprint: c.sprint_id ? (sprintName.get(c.sprint_id) ?? null) : null,
        humanTokens: c.human_tokens,
        priority: c.priority,
        due: c.due_date,
        prUrl: typeof c.metadata?.pr_url === "string" ? c.metadata.pr_url : null,
      },
    ];
  });
  const outBoards = boards
    .map((b) => ({
      id: b.id,
      name: b.name,
      slug: b.slug,
      client: b.client_company_id ? (clientName.get(b.client_company_id) ?? null) : null,
      currentSprint: current.get(b.id) ? { id: current.get(b.id)!.id, name: current.get(b.id)!.name } : null,
      // Only active epics take new cards; archived ones still name old cards.
      epics: epics.filter((e) => e.board_id === b.id && e.status === "active").sort((x, y) => x.name.localeCompare(y.name)).map((e) => ({ id: e.id, name: e.name })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { cards: outCards, boards: outBoards };
}

/**
 * A card's next code: the prefix the epic's cards already carry (or, on a
 * board with one prefix, the board's), and the next number among every card
 * with that prefix, archived ones included, so a code is never handed out
 * twice. Null when the epic and board have no coded card to learn the prefix
 * from: a code is never invented.
 */
export async function nextCardCode(boardId: string, epicId: string): Promise<string | null> {
  const coded = /^([A-Z][A-Z0-9]*)\.(\d+)$/;
  const prefixOf = (rows: { metadata: Record<string, unknown> | null }[]) => {
    for (const r of rows) {
      const m = typeof r.metadata?.code === "string" ? coded.exec(r.metadata.code) : null;
      if (m) return m[1];
    }
    return null;
  };
  const epicRows = mustRows(
    await companyOs.from("tasks").select("metadata").eq("epic_id", epicId).is("parent_task_id", null).not("metadata->>code", "is", null).order("created_at", { ascending: false }).limit(20),
    "[boards/person-cards] epic codes",
  ) as { metadata: Record<string, unknown> | null }[];
  let prefix = prefixOf(epicRows);
  if (!prefix) {
    const boardRows = mustRows(
      await companyOs.from("tasks").select("metadata").eq("board_id", boardId).is("parent_task_id", null).not("metadata->>code", "is", null).order("created_at", { ascending: false }).limit(50),
      "[boards/person-cards] board codes",
    ) as { metadata: Record<string, unknown> | null }[];
    const prefixes = new Set(boardRows.map((r) => (typeof r.metadata?.code === "string" ? coded.exec(r.metadata.code)?.[1] : undefined)).filter(Boolean));
    // Only a board whose cards share one prefix (a client board) names it.
    if (prefixes.size === 1) prefix = [...prefixes][0] as string;
  }
  if (!prefix) return null;
  const all = mustRows(
    await companyOs.from("tasks").select("metadata").like("metadata->>code", `${prefix}.%`),
    "[boards/person-cards] codes",
  ) as { metadata: Record<string, unknown> | null }[];
  let max = 0;
  for (const r of all) {
    const m = typeof r.metadata?.code === "string" ? coded.exec(r.metadata.code) : null;
    if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
  }
  return `${prefix}.${max + 1}`;
}

const PR_URL_BATCH = 25;

/** The PR links among `urls` that a card or subtask already carries. */
export async function prUrlsOnCards(urls: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  // A link is long, so the list is asked in small batches to keep each URL short.
  for (let i = 0; i < urls.length; i += PR_URL_BATCH) {
    const batch = urls.slice(i, i + PR_URL_BATCH);
    const rows = await mustPagesIn<{ metadata: Record<string, unknown> | null }>(batch, "[boards/person-cards] cards with these PRs", (slice, from, to) =>
      companyOs.from("tasks").select("metadata").in("metadata->>pr_url", slice).order("id").range(from, to),
    );
    for (const r of rows) if (typeof r.metadata?.pr_url === "string") found.add(r.metadata.pr_url);
  }
  return found;
}

type MoveTarget = { id: string; title: string; boardId: string; boardSlug: string; from: Column | null; to: Column; subject: { type: string | null; id: string | null } };

/**
 * Resolves each move: the card must be the person's own, open or not, on a
 * board they may work, and the board must have a column for the stage asked.
 * Nothing is written. A card that is not theirs answers DENIED, the same as
 * one that does not exist.
 */
export async function planPersonMoves(p: CardPerson, moves: { cardId: string; stage: CardStage }[]) {
  const ids = [...new Set(moves.map((m) => m.cardId))];
  const rows = (await mustPagesIn<unknown>(ids, "[boards/person-cards] cards to move", (slice, from, to) =>
    companyOs
      .from("tasks")
      .select("id, title, board_id, board_column_id, assignee_id, parent_task_id, archived_at, subject_type, subject_id, boards:boards!board_id(slug)")
      .in("id", slice)
      .order("id")
      .range(from, to),
  )) as {
    id: string;
    title: string;
    board_id: string;
    board_column_id: string | null;
    assignee_id: string | null;
    parent_task_id: string | null;
    archived_at: string | null;
    subject_type: string | null;
    subject_id: string | null;
    boards: { slug: string } | { slug: string }[] | null;
  }[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const boardIds = [...new Set(rows.map((r) => r.board_id))];
  const columns = await mustPagesIn<Column>(boardIds, "[boards/person-cards] columns", (slice, from, to) =>
    companyOs.from("board_columns").select("id, board_id, name, position, is_done, is_not_doing").in("board_id", slice).order("id").range(from, to),
  );
  const may = new Map<string, boolean>();
  for (const b of boardIds) may.set(b, await mayWork(p, b));

  const planned: MoveTarget[] = [];
  const refused: { cardId: string; error: string }[] = [];
  for (const m of moves) {
    const r = byId.get(m.cardId);
    if (!r || r.archived_at || r.parent_task_id || r.assignee_id !== p.personId || !may.get(r.board_id)) {
      refused.push({ cardId: m.cardId, error: r?.parent_task_id && r.assignee_id === p.personId ? "That is a subtask; move its card instead." : DENIED });
      continue;
    }
    const to = columnForStage(columns, r.board_id, m.stage);
    if (!to) {
      refused.push({ cardId: m.cardId, error: `Its board has no column for ${m.stage}.` });
      continue;
    }
    const from = columns.find((c) => c.id === r.board_column_id) ?? null;
    const slug = (Array.isArray(r.boards) ? r.boards[0] : r.boards)?.slug ?? "";
    planned.push({ id: r.id, title: r.title, boardId: r.board_id, boardSlug: slug, from, to, subject: { type: r.subject_type, id: r.subject_id } });
  }
  return { planned, refused };
}

/** Lands each planned move through the board's own landing. */
export async function movePersonCards(p: CardPerson, moves: { cardId: string; stage: CardStage }[]) {
  const { planned, refused } = await planPersonMoves(p, moves);
  const results: { cardId: string; title?: string; ok: boolean; error?: string }[] = refused.map((r) => ({ ...r, ok: false }));
  for (const t of planned) {
    if (t.from?.id === t.to.id) {
      results.push({ cardId: t.id, title: t.title, ok: true });
      continue;
    }
    const out: CardMoveOutcome = await landCard({
      taskId: t.id,
      actor: actorOf(p),
      from: { boardId: t.boardId, columnId: t.from?.id ?? null, ...(t.from ? { isDone: t.from.is_done } : {}) },
      to: { boardId: t.boardId, boardSlug: t.boardSlug, columnId: t.to.id, isDone: t.to.is_done, isNotDoing: t.to.is_not_doing },
      subject: t.subject,
      logNote: "Moved from the Edge8 connector",
      refreshSlugs: t.boardSlug ? [t.boardSlug] : [],
    });
    results.push(out.ok ? { cardId: t.id, title: t.title, ok: true } : { cardId: t.id, title: t.title, ok: false, error: out.error });
  }
  return results;
}
