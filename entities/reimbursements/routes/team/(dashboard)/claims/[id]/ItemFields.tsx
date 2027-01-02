"use client";

import { CLAIM_CATEGORIES, CLAIM_CATEGORY_LABEL, type ClaimCategory } from "@/entities/reimbursements/lib/categories";
import { PAID_HOW, PAID_HOW_LABEL, type PaidHow } from "@/entities/reimbursements/lib/claim-labels";
import { olderThan90Days } from "@/entities/reimbursements/lib/claim-rules";
import { CLAIM_CURRENCIES, formatOriginal, minorFromTyped } from "@/entities/reimbursements/lib/currencies";
import { saigonToday } from "@/kernel/config/dates";
import type { Draft } from "./item-draft";

// The receipt form's predefined fields (ItemForm): what it was, who sold it,
// when, how much, where and how it was paid.

export function ItemFields({
  d,
  id,
  set,
  onCurrency,
}: {
  d: Draft;
  id: (name: string) => string;
  set: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  onCurrency: (currency: string) => void;
}) {
  // What the amount will be saved as, shown back while it is typed (MO.9): a
  // phone's keypad decides which separator a person can type, and "62,80" was
  // saved as 6,280.00 with nothing on screen to say so.
  const reads = d.amount.trim() ? minorFromTyped(d.amount, d.currency) : null;

  return (
    <div className="u-grid-2">
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("desc")}>What it was</label>
        <input id={id("desc")} className="admin-input" value={d.description} placeholder="Taxi to the airport" onChange={(e) => set("description", e.target.value)} />
      </div>
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("seller")}>Seller</label>
        <input id={id("seller")} className="admin-input" value={d.seller} placeholder="Grab" onChange={(e) => set("seller", e.target.value)} />
      </div>
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("date")}>Date</label>
        <input id={id("date")} type="date" className="admin-input" value={d.boughtOn} onChange={(e) => set("boughtOn", e.target.value)} />
        {olderThan90Days(d.boughtOn || null, saigonToday()) && (
          <span className="admin-hint">More than 90 days ago. You can still claim it; the checker will see the date.</span>
        )}
      </div>
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("cat")}>Category</label>
        <select id={id("cat")} className="admin-select" value={d.category} onChange={(e) => set("category", e.target.value as ClaimCategory)}>
          {CLAIM_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CLAIM_CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </div>
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("cur")}>Currency</label>
        <select
          id={id("cur")}
          className="admin-select"
          value={d.currency}
          onChange={(e) => onCurrency(e.target.value)}
        >
          {CLAIM_CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("amount")}>Amount ({d.currency.toUpperCase()})</label>
        <input
          id={id("amount")}
          className="admin-input u-tabular"
          inputMode="decimal"
          value={d.amount}
          placeholder={d.currency === "vnd" ? "126,000" : "62.80"}
          onChange={(e) => set("amount", e.target.value)}
        />
        {reads !== null && <span className="admin-hint u-tabular">Reads as {formatOriginal(reads, d.currency)}</span>}
        {d.currency !== "vnd" && <span className="admin-hint">Converted to VND at Techcombank&apos;s selling rate on the date above.</span>}
      </div>
      {d.currency !== "vnd" && (
        <div className="admin-field">
          <label className="admin-label" htmlFor={id("charged")}>Amount deducted from your bank or card (₫), if you have it</label>
          <input
            id={id("charged")}
            className="admin-input u-tabular"
            inputMode="numeric"
            value={d.chargedVnd}
            placeholder="1,170,000"
            onChange={(e) => set("chargedVnd", e.target.value)}
          />
          <span className="admin-hint">
            Read from your bank deduction when you upload one. This is what you are paid back; the receipt&apos;s amount stays as reference. Without it, the receipt is paid at the
            bank&apos;s selling rate on its date.
          </span>
        </div>
      )}
      <div className="admin-field">
        <span className="admin-label">Where</span>
        <label className="u-row u-gap-1 u-items-center">
          <input type="checkbox" checked={d.boughtInVietnam} onChange={(e) => set("boughtInVietnam", e.target.checked)} />
          Bought in Vietnam
        </label>
      </div>
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("paid")}>How you paid</label>
        <select id={id("paid")} className="admin-select" value={d.paidHow} onChange={(e) => set("paidHow", e.target.value as PaidHow | "")}>
          <option value="">Not said</option>
          {PAID_HOW.map((p) => (
            <option key={p} value={p}>
              {PAID_HOW_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
