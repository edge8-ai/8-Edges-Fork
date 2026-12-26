// What a reading may put into the receipt form while its owner is filling it
// in (O1.164). The rule is the one a dropped file follows (receipt-reading
// `prefillFor`): only what the person left empty, and an amount in the
// currency it was paid in. A bank transfer is the one exception, as it is on
// the row (lone-deduction.ts): it is always in dong, so an amount typed in
// another currency gives way to what the bank took. The category is never
// touched, because the form starts on one and cannot tell that start from a
// choice.
//
// Pure and client-safe: the form fills itself with this, and its action hands
// the reading over through `readFieldsOf`.
import { boughtInVietnamByDefault } from "./claim-rules";
import { isClaimCurrency, typedFromMinor } from "./currencies";

/** The part of a reading the form can use. `amount` is in the currency's minor units. */
export type ReadFields = { seller: string | null; boughtOn: string | null; amount: number | null; currency: string | null };

/** The form's part of a reading, or null when nothing on the file could be read. */
export function readFieldsOf(reading: { seller: string | null; bought_on: string | null; amount_minor: number | null; currency: string | null }): ReadFields | null {
  const seller = reading.seller?.trim() || null;
  const amount = reading.amount_minor !== null && reading.amount_minor > 0 ? reading.amount_minor : null;
  if (!seller && !reading.bought_on && amount === null) return null;
  return { seller, boughtOn: reading.bought_on, amount, currency: reading.currency?.toLowerCase() ?? null };
}

/** The form's fields a reading may fill, as they are typed. */
type Fillable = { seller: string; boughtOn: string; amount: string; currency: string; boughtInVietnam: boolean };
export type FilledField = "seller" | "date" | "amount";
/** `movedToDong`: an amount typed in another currency was replaced by what the bank took. */
export type Filled = { filled: FilledField[]; movedToDong: boolean };

/** The form with its empty fields filled from the reading, and which ones were. */
export function fillFromReading<T extends Fillable>(form: T, read: ReadFields, transfer: boolean): Filled & { form: T } {
  const next = { ...form };
  const filled: FilledField[] = [];
  if (!form.seller.trim() && read.seller) {
    next.seller = read.seller;
    filled.push("seller");
  }
  if (!form.boughtOn && read.boughtOn) {
    next.boughtOn = read.boughtOn;
    filled.push("date");
  }
  const currency = read.currency ?? form.currency;
  const typed = form.amount.trim() !== "";
  const toDong = transfer && form.currency !== "vnd" && currency === "vnd";
  if ((!typed || toDong) && read.amount !== null && isClaimCurrency(currency)) {
    next.amount = typedFromMinor(read.amount, currency);
    filled.push("amount");
    if (currency !== form.currency) {
      next.currency = currency;
      // A transfer in dong may still have paid for something abroad, so where it was bought stays as the person left it.
      if (!transfer) next.boughtInVietnam = boughtInVietnamByDefault(currency);
    }
  }
  return { form: next, filled, movedToDong: typed && toDong && filled.includes("amount") };
}

/** The form with what a reading filled in emptied again, when its file is taken off. A field typed over since is no longer in `filled`. */
export function emptyFilled<T extends Fillable>(form: T, filled: FilledField[]): T {
  return {
    ...form,
    ...(filled.includes("seller") ? { seller: "" } : {}),
    ...(filled.includes("date") ? { boughtOn: "" } : {}),
    ...(filled.includes("amount") ? { amount: "" } : {}),
  };
}

/** What the file box says once a file has been read. `readable` is false when nothing could be read from it. */
export function readLine(v: Filled & { readable: boolean; transfer: boolean }): string {
  if (v.transfer && v.movedToDong) return "Read as a bank transfer, not a receipt, so the amount is now the dong the bank took. Say below why there is no receipt.";
  if (v.transfer) return "Read as a bank transfer, not a receipt. Say below why there is no receipt.";
  if (!v.readable) return "Attached. It could not be read, so fill in the fields yourself.";
  if (v.filled.length === 0) return "Read. Nothing you typed was changed.";
  const last = v.filled[v.filled.length - 1];
  const names = v.filled.length > 1 ? `${v.filled.slice(0, -1).join(", ")} and ${last}` : last;
  return `Read. Check the ${names} it filled in.`;
}
