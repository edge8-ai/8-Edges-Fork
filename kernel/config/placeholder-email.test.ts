import { describe, expect, it } from "vitest";
import { isPlaceholderEmail, placeholderEmail } from "./placeholder-email";

describe("isPlaceholderEmail", () => {
  it("knows the placeholder a contact added without an address carries", () => {
    expect(isPlaceholderEmail(placeholderEmail())).toBe(true);
    expect(isPlaceholderEmail(`  ${placeholderEmail().toUpperCase()} `)).toBe(true);
  });

  it("treats any address on the placeholder domain as no address", () => {
    expect(isPlaceholderEmail(placeholderEmail().replace(/^[^@]+/, "someone"))).toBe(true);
  });

  it("takes a real address as one", () => {
    expect(isPlaceholderEmail("ann@example.test")).toBe(false);
    expect(isPlaceholderEmail("no-email@example.test")).toBe(false);
    expect(isPlaceholderEmail(null)).toBe(false);
  });
});

describe("placeholderEmail", () => {
  it("makes one of its own for each contact, and the rule knows it", () => {
    const made = placeholderEmail();
    expect(made).toMatch(/^no-email\+[0-9a-f-]{36}@edge8\.local$/);
    expect(isPlaceholderEmail(made)).toBe(true);
    expect(made).not.toBe(placeholderEmail());
  });
});
