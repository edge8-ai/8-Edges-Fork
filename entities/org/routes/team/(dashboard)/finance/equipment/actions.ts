"use server";

import { revalidatePath } from "next/cache";
import { companyOs } from "@/kernel/data/supabase";
import { requirePermission } from "@/kernel/identity/access-request";
import { recordAudit } from "@/kernel/audit/audit";
import { EQUIPMENT_ADMIN_PATH, PURCHASES_PATH } from "@/entities/org/lib/equipment-purchases";
import { discardInvoicePdf, openInvoicePdf, storeInvoicePdf } from "@/entities/org/lib/equipment-invoices";

// The accountant's steps on an equipment purchase (org.equipment-purchase,
// Dave, 2026-11-28): mark an approved request ordered once the vendor is paid
// by company bank transfer, and upload the red invoice (hóa đơn đỏ) PDF when
// the vendor issues it. These are company purchases, never reimbursements, so
// the PDF goes to its own private bucket.

type Result = { ok: true } | { ok: false; error: string };

function refresh() {
  revalidatePath(PURCHASES_PATH);
  revalidatePath(EQUIPMENT_ADMIN_PATH);
  revalidatePath("/team/equipment");
}

export async function markOrdered(id: string): Promise<Result> {
  const { user } = await requirePermission("org.equipment-purchase");
  const { data, error } = await companyOs
    .from("equipment_requests")
    .update({ ordered_at: new Date().toISOString(), ordered_by: user.email ?? null })
    .eq("id", id)
    .eq("status", "approved")
    .is("ordered_at", null)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "Only an approved request that is not ordered yet can be marked ordered." };
  await recordAudit({ table: "equipment_requests", recordId: id, operation: "update", actor: user.email, newData: { ordered: true } });
  refresh();
  return { ok: true };
}

export async function uploadInvoice(id: string, formData: FormData): Promise<Result> {
  const { user } = await requirePermission("org.equipment-purchase");
  const number = String(formData.get("number") ?? "").trim();
  const file = formData.get("file");
  if (!number) return { ok: false, error: "Enter the red invoice number." };
  if (!(file instanceof File)) return { ok: false, error: "Choose the red invoice PDF." };

  const { data: req, error: readErr } = await companyOs
    .from("equipment_requests")
    .select("id, status, ordered_at")
    .eq("id", id)
    .maybeSingle();
  if (readErr) return { ok: false, error: readErr.message };
  if (!req || !req.ordered_at || !["approved", "fulfilled"].includes(req.status)) {
    return { ok: false, error: "Mark the purchase ordered before uploading its red invoice." };
  }

  const stored = await storeInvoicePdf(id, file);
  if (!stored.ok) return stored;
  const path = stored.path;

  const { error } = await companyOs
    .from("equipment_requests")
    .update({ invoice_number: number, invoice_file_path: path })
    .eq("id", id);
  if (error) {
    await discardInvoicePdf(path);
    return { ok: false, error: error.message };
  }
  await recordAudit({ table: "equipment_requests", recordId: id, operation: "update", actor: user.email, newData: { invoice_number: number } });
  refresh();
  return { ok: true };
}

export async function openInvoice(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const access = await requirePermission("org.equipment-purchase");
  return openInvoicePdf(access, id);
}
