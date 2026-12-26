import { describe, expect, it, vi } from "vitest";
import { isUnmounted } from "./unmounted";

// The list is named here, not read from the generated file, so these hold
// whatever this build's deployment hides.
vi.mock("./unmounted-routes.json", () => ({
  default: { routes: ["/admin/revenue/orders", "/portal/programs/[id]"], pages: ["/admin/revenue"] },
}));

describe("isUnmounted", () => {
  it("is true for a hidden route and every page beneath it", () => {
    expect(isUnmounted("/admin/revenue/orders")).toBe(true);
    expect(isUnmounted("/admin/revenue/orders/o1?tab=lines")).toBe(true);
    expect(isUnmounted("/portal/programs/p1/report")).toBe(true);
  });

  it("reads an absolute URL by its path, and ignores a query or a fragment", () => {
    expect(isUnmounted("https://app.example.com/admin/revenue/orders#top")).toBe(true);
    expect(isUnmounted("https://app.example.com/admin/contacts/p1")).toBe(false);
  });

  it("hides a single page alone, and keeps the pages beneath it", () => {
    expect(isUnmounted("/admin/revenue")).toBe(true);
    expect(isUnmounted("/admin/revenue/")).toBe(true);
    expect(isUnmounted("/admin/revenue/leads")).toBe(false);
  });

  it("is false for a page the build serves, and for one that only shares a prefix", () => {
    expect(isUnmounted("/admin/contacts")).toBe(false);
    expect(isUnmounted("/admin/revenue/ordersheet")).toBe(false);
    expect(isUnmounted("/portal/programs")).toBe(false);
  });
});
