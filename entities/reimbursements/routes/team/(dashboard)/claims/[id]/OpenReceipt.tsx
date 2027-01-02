"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

// Which receipt's form is open on the claim page: a receipt's id, "new" for
// one being typed in, or null. The list (ClaimItems) opens and closes it, and
// Submit (ClaimMoves), in a card of its own, waits for it: what is typed in an
// open form is not on the claim yet, so submitting then would send the receipt
// without it (O1.165). One copy, so the two cannot disagree.

type OpenReceipt = { open: string | null; setOpen: (id: string | null) => void };
const Context = createContext<OpenReceipt | null>(null);

/**
 * The receipt whose form is on screen. Removing a receipt from its own Edit
 * leaves its id behind, and a form that is gone must not hold Submit, so an id
 * counts only while its receipt can still be changed. Pure.
 */
export function openReceipt(picked: string | null, changeable: string[]): string | null {
  return picked === "new" || (picked !== null && changeable.includes(picked)) ? picked : null;
}

export function OpenReceiptProvider({ changeable, children }: { /** The ids of the receipts not removed from the claim. */ changeable: string[]; children: ReactNode }) {
  const [picked, setOpen] = useState<string | null>(null);
  return <Context.Provider value={{ open: openReceipt(picked, changeable), setOpen }}>{children}</Context.Provider>;
}

export function useOpenReceipt(): OpenReceipt {
  const value = useContext(Context);
  if (!value) throw new Error("useOpenReceipt needs an OpenReceiptProvider above it.");
  return value;
}
