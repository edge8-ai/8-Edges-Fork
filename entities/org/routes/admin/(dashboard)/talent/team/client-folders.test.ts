import { describe, expect, it } from "vitest";
import type { ClientPlacement } from "@/entities/contacts/client";
import {
  clientFolders,
  folderCount,
  isOpen,
  placedPeople,
  searchFor,
  setAllFolders,
  shownFolders,
  startState,
  toggleFolder,
} from "./client-folders";

// The Clients tab's folders (T1.113). Companies and people are invented.

const placed = (company_id: string, company_name: string, team_member_id: string, name: string): ClientPlacement => ({
  company_id, company_name, team_member_id, name, employee_number: null, role: null, employment_type: null, start_date: null,
});
const PLACEMENTS = [
  placed("c-1", "Acme", "tm-1", "Ánh Pham"),
  placed("c-1", "Acme", "tm-2", "Ben Okoro"),
  placed("c-2", "Borealis", "tm-1", "Ánh Pham"),
  placed("c-3", "Cobalt", "tm-3", "Cy Lund"),
];
const folders = clientFolders(PLACEMENTS);
const names = (state: ReturnType<typeof startState>) => shownFolders(folders, state).map((f) => `${f.name}: ${f.people.map((p) => p.name).join(", ")}`);
const openIds = (state: ReturnType<typeof startState>) => folders.map((f) => f.id).filter((id) => isOpen(state, id));

describe("client folders", () => {
  it("makes one folder per company, in the order given", () => {
    expect(folders.map((f) => [f.id, f.placed])).toEqual([["c-1", 2], ["c-2", 1], ["c-3", 1]]);
  });

  it("keeps two companies of one name in two folders", () => {
    expect(clientFolders([placed("c-1", "Acme", "tm-1", "Ánh Pham"), placed("c-2", "Acme", "tm-2", "Ben Okoro")])).toHaveLength(2);
  });

  it("counts a person placed with two clients once", () => {
    expect(placedPeople(PLACEMENTS)).toBe(3);
  });

  it("starts with only the first folder open, and with none when nobody is placed", () => {
    expect(openIds(startState(folders))).toEqual(["c-1"]);
    expect(startState([]).open).toEqual([]);
  });

  it("toggles one folder, and opens or closes them all", () => {
    const start = startState(folders);
    expect(openIds(toggleFolder(start, "c-3"))).toEqual(["c-1", "c-3"]);
    expect(openIds(toggleFolder(start, "c-1"))).toEqual([]);
    const all = setAllFolders(start, ["c-1", "c-2", "c-3"], true);
    expect(openIds(all)).toEqual(["c-1", "c-2", "c-3"]);
    expect(openIds(setAllFolders(all, ["c-1", "c-2", "c-3"], false))).toEqual([]);
  });
});

describe("searching the folders", () => {
  const start = startState(folders);

  it("keeps only the matching people, whatever their accents, and says how many it left out", () => {
    const state = searchFor(start, "anh");
    expect(names(state)).toEqual(["Acme: Ánh Pham", "Borealis: Ánh Pham"]);
    expect(shownFolders(folders, state).map(folderCount)).toEqual(["1 of 2 people", "1 person"]);
  });

  it("keeps everyone at a client whose name matches, and narrows by person and client together", () => {
    expect(names(searchFor(start, "acme"))).toEqual(["Acme: Ánh Pham, Ben Okoro"]);
    expect(names(searchFor(start, "anh bore"))).toEqual(["Borealis: Ánh Pham"]);
    expect(names(searchFor(start, "nobody"))).toEqual([]);
  });

  it("opens every folder it matches, and lets the reader close one", () => {
    const state = searchFor(start, "anh");
    expect([isOpen(state, "c-1"), isOpen(state, "c-2")]).toEqual([true, true]);
    const closed = toggleFolder(state, "c-2");
    expect([isOpen(closed, "c-1"), isOpen(closed, "c-2")]).toEqual([true, false]);
    // A new query opens its matches again.
    expect(isOpen(searchFor(closed, "anh p"), "c-2")).toBe(true);
  });

  it("closes and opens every matching folder at once", () => {
    const closed = setAllFolders(searchFor(start, "anh"), ["c-1", "c-2"], false);
    expect([isOpen(closed, "c-1"), isOpen(closed, "c-2")]).toEqual([false, false]);
    expect(isOpen(setAllFolders(closed, ["c-1", "c-2"], true), "c-2")).toBe(true);
  });

  it("returns to the folders that were open once the search is cleared", () => {
    const before = toggleFolder(start, "c-3");
    const during = toggleFolder(searchFor(before, "anh"), "c-1");
    expect(openIds(searchFor(during, ""))).toEqual(["c-1", "c-3"]);
    // Spaces alone are no search.
    expect(openIds(searchFor(before, "  "))).toEqual(["c-1", "c-3"]);
  });
});
