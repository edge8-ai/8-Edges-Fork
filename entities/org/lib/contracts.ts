// A team member's signed contracts (T1.107), as PDFs in the private
// employment-contracts bucket with one company_os.team_member_contracts_sensitive
// row each. A contract states pay, so this module owns the rule for who may
// open one (scripts/check-signed-links.mjs): a reader holding people.pay, and
// the person it is with, who opens their own and no other (T1.110).
//
// The PDF goes from the browser straight to storage on a one-time upload URL,
// because Vercel refuses a server action's body over about 4.5 MB and a scanned
// contract is often larger. So the browser hands back a path, and nothing it
// says is trusted: the path must be one this module gives out for that team
// member, the bytes are read back from storage and must start as a PDF does,
// and the hash is taken here.
import { createHash, randomUUID } from "node:crypto";
import { companyOs, supabase } from "@/kernel/data/supabase";
import { mustPages, mustRows } from "@/kernel/data/read";
import { isUuid } from "@/kernel/config/slug";
import type { Access } from "@/kernel/identity/access-model";
import type { TeamActor } from "@/kernel/identity/team-auth";
import { teamMemberIdsOf } from "./client-reviews/access";
import { isPdf } from "./equipment-invoices";
import { MAX_CONTRACT_BYTES, type ContractRow, type DatesRead } from "./contracts-shared";

export * from "./contracts-shared";

const BUCKET = "employment-contracts";
/** A link lasts a minute: long enough to open, too short to pass around. */
const LINK_SECONDS = 60;
const READ_ATOM = "people.pay";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UPLOAD_PATH = new RegExp(`^member/(${UUID})/${UUID}\\.pdf$`);

/** Whether a path is one startContractUpload gives out for this team member. Pure. */
export function isContractPathOf(teamMemberId: string, path: string): boolean {
  return UPLOAD_PATH.exec(path)?.[1] === teamMemberId;
}

/** A one-time URL the browser puts one contract PDF to, under the team member's own folder. */
export async function startContractUpload(teamMemberId: string): Promise<Result<{ signedUrl: string; path: string }>> {
  const path = `member/${teamMemberId}/${randomUUID()}.pdf`;
  if (!isContractPathOf(teamMemberId, path)) return { ok: false, error: "No such team member." };
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Could not start the upload. Try again." };
  return { ok: true, signedUrl: data.signedUrl, path };
}

/** The bytes of an uploaded contract, read back from storage, or why they are refused. */
export async function contractBytes(teamMemberId: string, path: string): Promise<Result<{ bytes: Uint8Array }>> {
  if (!isContractPathOf(teamMemberId, path)) return { ok: false, error: "Upload the contract PDF again." };
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) return { ok: false, error: "The PDF did not arrive. Upload it again." };
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength > MAX_CONTRACT_BYTES) return { ok: false, error: "The PDF is over 10 MB. Export a smaller copy." };
  if (!isPdf(bytes)) return { ok: false, error: "That file is not a PDF." };
  return { ok: true, bytes };
}

/**
 * Takes back an uploaded PDF that was never saved. A file any contract row
 * names is kept, an archived row included, so a crafted path cannot delete a
 * contract on file; so is one whose rows could not be read.
 */
export async function discardContractUpload(teamMemberId: string, path: string): Promise<Result> {
  if (!isContractPathOf(teamMemberId, path)) return { ok: false, error: "No such upload." };
  const { data, error } = await companyOs.from("team_member_contracts_sensitive").select("id").eq("storage_path", path).maybeSingle();
  if (error) return { ok: false, error: "Could not remove the upload." };
  if (data) return { ok: false, error: "This contract is on file." };
  const { error: rmErr } = await supabase.storage.from(BUCKET).remove([path]);
  if (rmErr) {
    console.error("[org/contracts] could not remove an unsaved contract", path, rmErr.message);
    return { ok: false, error: "Could not remove the upload." };
  }
  return { ok: true };
}

/** Storage lists at most this many entries a call; a folder with more is paged. */
const LIST_PAGE = 1000;

type StoredEntry = { name: string; id: string | null; created_at?: string | null };

/** One folder of the bucket, every page of it. A failed listing is raised, never a short list. */
async function listFolder(prefix: string): Promise<StoredEntry[]> {
  const entries: StoredEntry[] = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: LIST_PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`listing the contracts bucket: ${error.message}`);
    entries.push(...((data ?? []) as StoredEntry[]));
    if ((data ?? []).length < LIST_PAGE) return entries;
  }
}

export type UnsavedUpload = { teamMemberId: string; path: string };

/**
 * The uploads stored before `before` (epoch ms) that no contract row names, an
 * archived row included: a check panel that was closed without Save or Cancel.
 * A file whose age Storage does not give is left out, and so is one whose path
 * this module does not give out. Every read raises when it fails, so an error
 * never reads as "no row names it".
 */
export async function unsavedContractUploads(before: number): Promise<{ stored: number; unsaved: UnsavedUpload[] }> {
  let stored = 0;
  const old: UnsavedUpload[] = [];
  for (const folder of await listFolder("member")) {
    if (folder.id) continue;
    for (const file of await listFolder(`member/${folder.name}`)) {
      const path = `member/${folder.name}/${file.name}`;
      if (!isContractPathOf(folder.name, path)) continue;
      stored += 1;
      if (file.created_at && Date.parse(file.created_at) < before) old.push({ teamMemberId: folder.name, path });
    }
  }
  // Read after the listing, so a contract saved in between is already named.
  const rows = await mustPages<{ storage_path: string }>("[org/contracts] contracts naming a stored PDF", (from, to) =>
    companyOs.from("team_member_contracts_sensitive").select("storage_path").order("id").range(from, to),
  );
  const named = new Set(rows.map((r) => r.storage_path));
  return { stored, unsaved: old.filter((f) => !named.has(f.path)) };
}

/**
 * A team member's contracts that still show, newest start first and, on the
 * same start, newest upload first, so a corrected copy comes before the one it
 * corrects. A failed read is raised, never an empty list.
 */
export async function listContracts(teamMemberId: string): Promise<ContractRow[]> {
  const rows = mustRows(
    await companyOs
      .from("team_member_contracts_sensitive")
      .select("id, filename, starts_on, ends_on, created_at")
      .eq("team_member_id", teamMemberId)
      .is("archived_at", null)
      .order("starts_on", { ascending: false })
      .order("created_at", { ascending: false }),
    "[org/contracts] team_member_contracts_sensitive",
  );
  return rows.map((r) => ({ id: r.id, filename: r.filename, startsOn: r.starts_on, endsOn: r.ends_on, submittedAt: r.created_at }));
}

export type NewContract = {
  teamMemberId: string;
  filename: string;
  path: string;
  bytes: Uint8Array;
  startsOn: string;
  endsOn: string | null;
  datesRead: DatesRead | null;
  uploadedBy: string | null;
};

/**
 * Writes the row of an uploaded PDF. The caller has checked who is asking, the
 * dates and, through contractBytes, the file. When the row cannot be written
 * the file stays, because the check panel is still open on it: the admin saves
 * again, or cancels, which discards it.
 */
export async function saveContract(c: NewContract): Promise<Result<{ id: string }>> {
  const { data, error } = await companyOs
    .from("team_member_contracts_sensitive")
    .insert({
      team_member_id: c.teamMemberId,
      starts_on: c.startsOn,
      ends_on: c.endsOn,
      filename: c.filename.trim() || "contract.pdf",
      storage_path: c.path,
      sha256: createHash("sha256").update(c.bytes).digest("hex"),
      size_bytes: c.bytes.byteLength,
      dates_read: c.datesRead,
      uploaded_by: c.uploadedBy,
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[org/contracts] could not save a contract", error?.message);
    return { ok: false, error: "Could not save the contract. Try again." };
  }
  return { ok: true, id: data.id };
}

export type ContractDates = { starts_on: string; ends_on: string | null };

/**
 * Corrects the dates of a contract that still shows, and gives back what they
 * were, for the audit row. The caller has checked who is asking and the dates.
 */
export async function updateContractDates(teamMemberId: string, contractId: string, dates: ContractDates): Promise<Result<{ before: ContractDates }>> {
  const { data: before, error: readErr } = await companyOs
    .from("team_member_contracts_sensitive")
    .select("starts_on, ends_on")
    .eq("id", contractId)
    .eq("team_member_id", teamMemberId)
    .is("archived_at", null)
    .maybeSingle();
  if (readErr) return { ok: false, error: "Could not read the contract. Try again." };
  if (!before) return { ok: false, error: "This contract is no longer on file." };
  const { data, error } = await companyOs
    .from("team_member_contracts_sensitive")
    .update({ starts_on: dates.starts_on, ends_on: dates.ends_on })
    .eq("id", contractId)
    .eq("team_member_id", teamMemberId)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("[org/contracts] could not change a contract's dates", error.message);
    return { ok: false, error: "Could not save the dates. Try again." };
  }
  if (!data) return { ok: false, error: "This contract is no longer on file." };
  return { ok: true, before };
}

/**
 * Takes a contract off the profile and out of the person's own list. The row
 * is archived and its PDF stays in private storage, so a mistake can be put
 * right; nothing in the app opens an archived one. `gone` tells a contract that
 * had already left the file from a write that failed.
 */
export async function archiveContract(
  teamMemberId: string,
  contractId: string,
  by: string | null,
): Promise<{ ok: true } | { ok: false; gone: boolean; error: string }> {
  const { data, error } = await companyOs
    .from("team_member_contracts_sensitive")
    .update({ archived_at: new Date().toISOString(), archived_by: by })
    .eq("id", contractId)
    .eq("team_member_id", teamMemberId)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("[org/contracts] could not archive a contract", error.message);
    return { ok: false, gone: false, error: "Could not delete the contract. Try again." };
  }
  if (!data) return { ok: false, gone: true, error: "This contract is no longer on file." };
  return { ok: true };
}

/** `missing` tells a contract the reader has none of from a read or a signing that failed. */
export type OpenedContract = { ok: true; url: string } | { ok: false; missing: boolean };

const MISSING: OpenedContract = { ok: false, missing: true };

/** A one-minute link to one of a team member's contracts, for a reader who may open it. */
export async function openContractPdf(reader: Pick<Access, "may"> | null, teamMemberId: string, contractId: string): Promise<OpenedContract> {
  if (!reader?.may(READ_ATOM)) return MISSING;
  return signContract(teamMemberId, contractId);
}

/**
 * The signed-in person's own contracts, in listContracts' order. Someone who
 * left and came back has a team-member row for each time, and the contracts of
 * every one of them are theirs. A failed read is raised.
 */
export async function ownContracts(actor: Pick<TeamActor, "personId">): Promise<ContractRow[]> {
  const lists = await Promise.all((await teamMemberIdsOf(actor.personId)).map(listContracts));
  return lists.flat().sort((a, b) => b.startsOn.localeCompare(a.startsOn) || b.submittedAt.localeCompare(a.submittedAt));
}

/**
 * A one-minute link to one of the signed-in person's own contracts, from any of
 * their team-member rows. The caller passes the actor requireTeamMember gave
 * and never an id from the request, so another person's contract id finds nothing.
 */
export async function openOwnContractPdf(actor: Pick<TeamActor, "personId">, contractId: string): Promise<OpenedContract> {
  for (const teamMemberId of await teamMemberIdsOf(actor.personId)) {
    const opened = await signContract(teamMemberId, contractId);
    if (opened.ok || !opened.missing) return opened;
  }
  return MISSING;
}

/** Signs a link to a contract of this team member that still shows. Its two callers above own who may ask. */
async function signContract(teamMemberId: string, contractId: string): Promise<OpenedContract> {
  // Both can come from an address, and an id that is not one is no contract.
  if (!isUuid(teamMemberId) || !isUuid(contractId)) return MISSING;
  const { data, error } = await companyOs
    .from("team_member_contracts_sensitive")
    .select("storage_path")
    .eq("id", contractId)
    .eq("team_member_id", teamMemberId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) {
    console.error("[org/contracts] could not read a contract to open", error.message);
    return { ok: false, missing: false };
  }
  if (!data) return MISSING;
  const { data: signed, error: signErr } = await supabase.storage.from(BUCKET).createSignedUrl(data.storage_path, LINK_SECONDS);
  if (signErr || !signed) {
    console.error("[org/contracts] could not sign a link to a contract", signErr?.message);
    return { ok: false, missing: false };
  }
  return { ok: true, url: signed.signedUrl };
}
