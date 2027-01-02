import type { ClientPlacement } from "@/entities/contacts/client";
import { matchesPersonQuery } from "@/kernel/config/people-name";

// The rules of the Team page's Clients tab (T1.113): how placements become
// folders, what a search keeps, and which folders are open. Plain functions, so
// the tests can walk them without a browser; ClientFolders.tsx holds the state.

export type ClientFolder = {
  id: string;
  name: string;
  /** The placements to list: all of them, or the ones a search matched. */
  people: ClientPlacement[];
  /** How many are placed there, whatever the search left out. */
  placed: number;
};

/** One folder per company, in the order the placements came. */
export function clientFolders(placements: readonly ClientPlacement[]): ClientFolder[] {
  const folders = new Map<string, ClientFolder>();
  for (const p of placements) {
    const folder = folders.get(p.company_id) ?? { id: p.company_id, name: p.company_name, people: [], placed: 0 };
    folder.people.push(p);
    folder.placed += 1;
    folders.set(p.company_id, folder);
  }
  return [...folders.values()];
}

/** How many different people the placements cover: one person can be placed with several clients. */
export function placedPeople(placements: readonly ClientPlacement[]): number {
  return new Set(placements.map((p) => p.team_member_id)).size;
}

/** "3 people", or "1 of 3 people" while a search hides the rest. */
export function folderCount(folder: ClientFolder): string {
  const all = `${folder.placed} ${folder.placed === 1 ? "person" : "people"}`;
  return folder.people.length === folder.placed ? all : `${folder.people.length} of ${all}`;
}

// `open` is what the reader opened while browsing. A search opens every folder
// it matches, so it keeps its own list instead: `shut`, the ones closed by hand
// since the query last changed. Clearing the search returns to `open` as it was.
export type FoldersState = { query: string; open: readonly string[]; shut: readonly string[] };

const searching = (state: FoldersState) => state.query.trim() !== "";
const flip = (ids: readonly string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

/** Every folder closed except the first. */
export function startState(folders: readonly ClientFolder[]): FoldersState {
  return { query: "", open: folders.slice(0, 1).map((f) => f.id), shut: [] };
}

/** The folders to draw. Each word may match the person or the client, so a client's name keeps everyone placed there. */
export function shownFolders(folders: readonly ClientFolder[], state: FoldersState): ClientFolder[] {
  if (!searching(state)) return [...folders];
  return folders
    .map((f) => ({ ...f, people: f.people.filter((p) => matchesPersonQuery(`${p.name} ${f.name}`, state.query)) }))
    .filter((f) => f.people.length > 0);
}

export function isOpen(state: FoldersState, id: string): boolean {
  return searching(state) ? !state.shut.includes(id) : state.open.includes(id);
}

export function searchFor(state: FoldersState, query: string): FoldersState {
  return { ...state, query, shut: [] };
}

export function toggleFolder(state: FoldersState, id: string): FoldersState {
  return searching(state) ? { ...state, shut: flip(state.shut, id) } : { ...state, open: flip(state.open, id) };
}

/** Open or close every folder on screen. */
export function setAllFolders(state: FoldersState, ids: readonly string[], open: boolean): FoldersState {
  return searching(state) ? { ...state, shut: open ? [] : ids } : { ...state, open: open ? ids : [] };
}
