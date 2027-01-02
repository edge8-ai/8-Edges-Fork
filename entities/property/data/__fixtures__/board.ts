import { script } from "@/kernel/data/testing/fake-company-os";

// The property board as the scripted database answers it: marked in its metadata, with every kind of
// column a card can sit in. Ids are invented.

export const BOARD_ID = "b-prop";

export function scriptBoard({ waiting = true, metadata = { property_board: true, property_must_cards: "write" } }: { waiting?: boolean; metadata?: Record<string, unknown> } = {}): void {
  script("boards", { data: [{ id: "b-other", slug: "other", metadata: null, sort_order: 1 }, { id: BOARD_ID, slug: "property", metadata, sort_order: 2 }] });
  const column = (id: string, name: string, flags: { is_done?: boolean; is_not_doing?: boolean } = {}) => ({ id, name, position: 1, is_done: false, is_not_doing: false, ...flags });
  script("board_columns", {
    data: [
      column("c-todo", "To do"),
      column("c-doing", "Doing"),
      ...(waiting ? [column("c-waiting", "Waiting")] : []),
      column("c-done", "Done", { is_done: true }),
      column("c-not", "Not Doing", { is_not_doing: true }),
    ],
  });
}

/** A deployment where no board is marked as the property board. */
export const scriptNoBoard = (): void => script("boards", { data: [{ id: "b-other", slug: "other", metadata: { property_board: false }, sort_order: 1 }] });
