"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { requirePermission } from "@/kernel/identity/access-request";
import { recordAudit } from "@/kernel/audit/audit";
import {
  archiveContract,
  contractBytes,
  discardContractUpload,
  saveContract,
  startContractUpload,
  updateContractDates,
  type DatesRead,
} from "@/entities/org/lib/contracts";
import { DatesReadSchema, readContractDates } from "@/entities/org/lib/contract-dates";
import type { SaveResult } from "../actions";
import { ContractDatesInput, ContractInput, ContractUploadInput } from "./contract-schemas";

// Contracts (T1.107). A contract states pay, so every step needs people.pay on
// top of the page's atom, as the salary change does. The browser puts the PDF
// straight to private storage, then the server reads its dates, and a row is
// written only when the admin saves the dates they checked. Cancel discards
// the uploaded file. A saved contract can be corrected, replaced or deleted
// (T1.110); a delete archives the row, and every change has an audit row.
export type ContractUploadResult = { ok: true; signedUrl: string; path: string } | { ok: false; error: string };
export type ContractReadResult = { ok: true; dates: DatesRead } | { ok: false; error: string };

/** `note` is what the admin still has to do after a save that went through. */
export type ContractSaveResult = { ok: true; note?: string } | { ok: false; error: string };

const refused = (e: z.ZodError) => ({ ok: false as const, error: e.issues[0]?.message ?? "Check the contract and try again." });

export async function startContractPdf(teamMemberId: string): Promise<ContractUploadResult> {
  const access = await requirePermission("org.people");
  if (!access.may("people.pay")) return { ok: false, error: "Not authorized." };
  return startContractUpload(teamMemberId);
}

export async function readContractPdf(teamMemberId: string, path: string): Promise<ContractReadResult> {
  const access = await requirePermission("org.people");
  if (!access.may("people.pay")) return { ok: false, error: "Not authorized." };
  const got = await contractBytes(teamMemberId, String(path));
  if (!got.ok) {
    // A file that is refused here never reaches the check panel, so nobody
    // could cancel it: it is taken back now.
    await discardContractUpload(teamMemberId, String(path));
    return got;
  }
  return { ok: true, dates: await readContractDates(got.bytes) };
}

export async function discardContractPdf(teamMemberId: string, path: string): Promise<SaveResult> {
  const access = await requirePermission("org.people");
  if (!access.may("people.pay")) return { ok: false, error: "Not authorized." };
  return discardContractUpload(teamMemberId, String(path));
}

export async function saveContractPdf(teamMemberId: string, formData: FormData): Promise<ContractSaveResult> {
  const access = await requirePermission("org.people");
  if (!access.may("people.pay")) return { ok: false, error: "Not authorized." };
  const fields = Object.fromEntries(formData);
  const upload = ContractUploadInput.safeParse({ ...fields, teamMemberId });
  if (!upload.success) return refused(upload.error);
  const dates = ContractDatesInput.safeParse(fields);
  if (!dates.success) return refused(dates.error);
  const { path, filename, replaces } = upload.data;
  const { startsOn, endsOn } = dates.data;
  const got = await contractBytes(teamMemberId, path);
  if (!got.ok) return got;
  // What the reader suggested, kept to see how often it is corrected. It comes
  // back from the browser, so it is parsed and dropped when it is not one.
  let datesRead: DatesRead | null = null;
  try {
    const parsed = DatesReadSchema.safeParse(JSON.parse(String(formData.get("dates_read") ?? "null")));
    datesRead = parsed.success ? parsed.data : null;
  } catch {
    datesRead = null;
  }
  const saved = await saveContract({
    teamMemberId,
    filename,
    path,
    bytes: got.bytes,
    startsOn,
    endsOn,
    datesRead,
    uploadedBy: access.personId,
  });
  if (!saved.ok) return saved;
  await recordAudit({
    table: "team_member_contracts_sensitive",
    recordId: saved.id,
    operation: "insert",
    actor: access.user.email,
    newData: { team_member_id: teamMemberId, starts_on: startsOn, ends_on: endsOn },
    context: replaces ? { replaces } : undefined,
  });
  // The new PDF is on file before the old one goes, so a failure here leaves a
  // contract too many and never none.
  let note: string | undefined;
  if (replaces) {
    const gone = await archiveContract(teamMemberId, replaces, access.personId);
    if (gone.ok) {
      await recordAudit({
        table: "team_member_contracts_sensitive",
        recordId: replaces,
        operation: "archive",
        actor: access.user.email,
        context: { replaced_by: saved.id },
      });
    } else {
      note = gone.gone
        ? "The new PDF is saved. The one it replaces was already off the list, so check that no other copy is listed."
        : "The new PDF is saved, but the old one is still listed. Delete it from the list.";
    }
  }
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return { ok: true, note };
}

export async function saveContractDates(teamMemberId: string, contractId: string, formData: FormData): Promise<ContractSaveResult> {
  const access = await requirePermission("org.people");
  if (!access.may("people.pay")) return { ok: false, error: "Not authorized." };
  const input = ContractInput.safeParse({ teamMemberId, contractId });
  if (!input.success) return refused(input.error);
  const parsed = ContractDatesInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return refused(parsed.error);
  const dates = { starts_on: parsed.data.startsOn, ends_on: parsed.data.endsOn };
  const saved = await updateContractDates(teamMemberId, contractId, dates);
  if (!saved.ok) return saved;
  await recordAudit({
    table: "team_member_contracts_sensitive",
    recordId: contractId,
    operation: "update",
    actor: access.user.email,
    oldData: saved.before,
    newData: dates,
  });
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return { ok: true };
}

export async function deleteContract(teamMemberId: string, contractId: string): Promise<SaveResult> {
  const access = await requirePermission("org.people");
  if (!access.may("people.pay")) return { ok: false, error: "Not authorized." };
  const input = ContractInput.safeParse({ teamMemberId, contractId });
  if (!input.success) return refused(input.error);
  const gone = await archiveContract(teamMemberId, contractId, access.personId);
  if (!gone.ok) return { ok: false, error: gone.error };
  await recordAudit({ table: "team_member_contracts_sensitive", recordId: contractId, operation: "archive", actor: access.user.email });
  revalidatePath(`/admin/talent/team/${teamMemberId}`);
  return { ok: true };
}
