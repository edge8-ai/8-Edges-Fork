import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { fakeSupabase } from "@/kernel/data/testing/fake-company-os";

// Your contracts on My details (T1.110): read only, the current one first, no
// card for someone with none on file, and a failed read that says so.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { OwnContracts } from "./OwnContracts";

const TODAY = "2026-12-22";
const old = { id: "c-old", filename: "first.pdf", startsOn: "2024-07-08", endsOn: "2026-12-31", submittedAt: "2024-07-01T03:00:00Z" };
const renewal = { id: "c-new", filename: "renewal.pdf", startsOn: "2026-12-01", endsOn: null, submittedAt: "2026-11-20T03:00:00Z" };
const html = (contracts: (typeof old | typeof renewal)[] | null) => renderToStaticMarkup(<OwnContracts contracts={contracts} today={TODAY} />);

it("shows each contract with its submission date and a link to the reader's own route", () => {
  const out = html([renewal, old]);
  expect(out.indexOf("renewal.pdf")).toBeLessThan(out.indexOf("first.pdf"));
  expect(out).toContain("Replaced");
  expect(out).toContain("Submitted Nov 20, 2026");
  expect(out).toContain('href="/team/profile/contract/c-new"');
  expect(out).not.toContain("<button");
});

it("draws nothing for someone with no contract on file", () => {
  expect(html([])).toBe("");
});

it("says a failed read failed, never that there are none", () => {
  expect(html(null)).toContain("could not be loaded");
});
