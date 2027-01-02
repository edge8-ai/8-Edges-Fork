// The red invoice PDFs of equipment purchases (Dave, 2026-11-28), in the
// private equipment-invoices bucket. This module owns the rule for who may
// open one (scripts/check-signed-links.mjs): a reader holding
// org.equipment-purchase, and nobody else. Nothing the browser says about a
// file is trusted: the bytes must start as a PDF does.
import { companyOs, supabase } from "@/kernel/data/supabase";
import type { Access } from "@/kernel/identity/access-model";

const BUCKET = "equipment-invoices";
/** The bucket's own limit, said here so the person hears it before the upload. */
export const MAX_INVOICE_BYTES = 10_485_760;
/** A link lasts a minute: long enough to open, too short to pass around. */
const LINK_SECONDS = 60;
const READ_ATOM = "org.equipment-purchase";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Whether the bytes start as a PDF does ("%PDF-"). Pure. */
export function isPdf(head: Uint8Array): boolean {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => head[i] === b);
}

/** Stores the PDF for a request and returns its path. The caller has checked the request may take one. */
export async function storeInvoicePdf(requestId: string, file: File): Promise<Result<{ path: string }>> {
  if (file.size === 0) return { ok: false, error: "Choose the red invoice PDF." };
  if (file.size > MAX_INVOICE_BYTES) return { ok: false, error: "The PDF is over 10 MB. Export a smaller copy." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return { ok: false, error: `${file.name} is not a PDF.` };
  const path = `request/${requestId}/${Date.now()}.pdf`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (error) return { ok: false, error: `Could not store the PDF: ${error.message}` };
  return { ok: true, path };
}

/** Takes back a stored PDF whose row could not be written. */
export async function discardInvoicePdf(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) console.error("[org/equipment] could not remove an unsaved red invoice", path, error.message);
}

/** A one-minute link to a request's red invoice, for a reader who may open it. */
export async function openInvoicePdf(reader: Pick<Access, "may"> | null, requestId: string): Promise<Result<{ url: string }>> {
  if (!reader?.may(READ_ATOM)) return { ok: false, error: "You can't open this red invoice." };
  const { data, error } = await companyOs.from("equipment_requests").select("invoice_file_path").eq("id", requestId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data?.invoice_file_path) return { ok: false, error: "No red invoice is uploaded for this purchase." };
  const { data: signed, error: signErr } = await supabase.storage.from(BUCKET).createSignedUrl(data.invoice_file_path, LINK_SECONDS);
  if (signErr || !signed) return { ok: false, error: signErr?.message ?? "Could not open the PDF." };
  return { ok: true, url: signed.signedUrl };
}
