import { describe, expect, it } from "vitest";
import { emptyFilled, fillFromReading, readFieldsOf, readLine } from "./form-fill";

// O1.164: a file on the receipt form is read while its owner is typing. The
// reading may fill what is empty and never what they wrote.
const empty = { description: "Three keys", seller: "", boughtOn: "", amount: "", currency: "vnd", boughtInVietnam: true };
const read = { seller: "Locksmith", boughtOn: "2026-12-22", amount: 180_000, currency: "vnd" };

describe("filling the form from a reading", () => {
  it("fills the seller, the date and the amount left empty, and nothing else", () => {
    const out = fillFromReading(empty, read, false);
    expect(out.form).toEqual({ ...empty, seller: "Locksmith", boughtOn: "2026-12-22", amount: out.form.amount });
    expect(out.form.amount.replace(/\D/g, "")).toBe("180000");
    expect(out.filled).toEqual(["seller", "date", "amount"]);
  });

  it("never changes what was typed", () => {
    const typed = { ...empty, seller: "Mr Key", boughtOn: "2026-12-21", amount: "200,000" };
    expect(fillFromReading(typed, read, false)).toEqual({ form: typed, filled: [], movedToDong: false });
  });

  it("takes an amount in the currency it was paid in, and moves the purchase abroad with it", () => {
    const { form } = fillFromReading(empty, { ...read, amount: 6280, currency: "aud" }, false);
    expect(form).toMatchObject({ amount: "62.80", currency: "aud", boughtInVietnam: false });
  });

  it("leaves the amount alone in a currency the form does not offer", () => {
    const out = fillFromReading(empty, { ...read, currency: "xyz" }, false);
    expect(out.form).toMatchObject({ amount: "", currency: "vnd" });
    expect(out.filled).toEqual(["seller", "date"]);
  });

  it("puts a bank transfer in dong over an amount typed in another currency, and says it did", () => {
    const out = fillFromReading({ ...empty, amount: "111.11", currency: "usd", boughtInVietnam: false }, { ...read, amount: 2_937_648 }, true);
    expect(out.form).toMatchObject({ currency: "vnd", boughtInVietnam: false });
    expect(out.form.amount.replace(/\D/g, "")).toBe("2937648");
    expect(out.movedToDong).toBe(true);
  });

  it("empties again only what it filled, when the file is taken off", () => {
    const { form } = fillFromReading({ ...empty, seller: "Mr Key" }, read, false);
    expect(emptyFilled(form, ["date", "amount"])).toMatchObject({ seller: "Mr Key", boughtOn: "", amount: "", description: "Three keys" });
  });
});

describe("the part of a reading the form uses", () => {
  it("is nothing when nothing on the file could be read", () => {
    expect(readFieldsOf({ seller: "  ", bought_on: null, amount_minor: 0, currency: "VND" })).toBeNull();
  });

  it("is the seller, date and amount, with the currency as the form names it", () => {
    expect(readFieldsOf({ seller: " Locksmith ", bought_on: "2026-12-22", amount_minor: 180_000, currency: "VND" })).toEqual(read);
  });
});

describe("what the file box says", () => {
  const nothing = { filled: [], movedToDong: false };
  it("names what it filled in", () => {
    expect(readLine({ filled: ["seller", "date", "amount"], movedToDong: false, readable: true, transfer: false })).toBe("Read. Check the seller, date and amount it filled in.");
    expect(readLine({ filled: ["date"], movedToDong: false, readable: true, transfer: false })).toBe("Read. Check the date it filled in.");
  });

  it("says when nothing changed, when nothing could be read, and when the file is a transfer", () => {
    expect(readLine({ ...nothing, readable: true, transfer: false })).toBe("Read. Nothing you typed was changed.");
    expect(readLine({ ...nothing, readable: false, transfer: false })).toMatch(/could not be read/);
    expect(readLine({ ...nothing, readable: true, transfer: true })).toBe("Read as a bank transfer, not a receipt. Say below why there is no receipt.");
    expect(readLine({ filled: ["amount"], movedToDong: true, readable: true, transfer: true })).toMatch(/the amount is now the dong the bank took/);
  });
});
