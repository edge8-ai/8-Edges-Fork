// Portal "AI Programs" data access. Same discipline as client-work-requests.ts:
// every read/write is scoped to the actor's own companyScope, and cross-company
// ids are rejected (IDOR guard). Plans are read and written through ./data; the
// programs, their documents and the private bucket the files are in belong to
// client-programs, whose door answers for the ids checked here.
// Plan: docs/plans/2026-07-19-clients-page-and-ai-programs.md

import { mustRows, ReadFailure } from "@/kernel/data/read";
import {
  createSignedDocumentUpload,
  discardProgram,
  documentsOfPrograms,
  getDocumentRow,
  liveProgramsOfCompanies,
  openProgram,
  programInCompanies,
  programOrRaise,
  recordDocument,
  signedDownloadForPath,
} from "@/entities/client-programs";
import type { PortalActor } from "@/kernel/identity/portal-auth";
import { insertProgramPlan, portalRead } from "@/entities/portal/lib/data";
import { canContribute, ROLE_DENIED } from "@/entities/portal/lib/roles";
import { uploaderLabels } from "@/entities/portal/lib/uploader-label";
import { ensureProgramBoard } from "@/entities/boards";

export type ProgramMethod = "upload" | "chat";
export type ProgramStatus = "draft" | "active" | "complete";

export type PortalProgramDocument = {
  id: string;
  filename: string;
  sizeBytes: number | null;
  uploadedBy: string | null;
  /** Who uploaded it, as a client may read it: never the stored email (S.16.21). */
  uploaderName: string | null;
  createdAt: string;
};

export type PortalProgramPlan = {
  id: string;
  title: string;
  method: ProgramMethod;
  hasBrief: boolean;
  createdAt: string;
};

export type PortalAiProgram = {
  id: string;
  companyId: string;
  name: string;
  status: ProgramStatus;
  createdAt: string;
  plans: PortalProgramPlan[];
  documents: PortalProgramDocument[];
};

type Err = { ok: false; error: string };
export type Result<T = unknown> = ({ ok: true } & T) | Err;

// The single company an actor acts under. Portal clients almost always have one
// membership; when they have several, the form supplies the chosen companyId,
// which we still validate against companyScope.
function resolveCompanyId(actor: PortalActor, companyId?: string): string | null {
  if (companyId) return actor.companyScope.includes(companyId) ? companyId : null;
  return actor.companyScope.length === 1 ? actor.companyScope[0] : null;
}

// IDOR guard: resolve a program only if it belongs to one of the actor's
// companies. Returns the program's company_id for building storage paths.
async function ownedProgram(actor: PortalActor, programId: string): Promise<{ companyId: string } | null> {
  const program = programOrRaise(
    await programInCompanies(programId, actor.companyScope),
    "[portal] ai_programs (ownedProgram)",
  );
  return program ? { companyId: program.companyId } : null;
}

// Name and id of every non-archived program in scope, for the sidebar links.
export async function listProgramNamesForActor(actor: PortalActor): Promise<{ id: string; name: string }[]> {
  if (actor.companyScope.length === 0) return [];
  const { data, error } = await liveProgramsOfCompanies(actor.companyScope);
  if (error) console.error("[portal] ai_programs read failed:", error.message);
  return (data ?? []).map((p) => ({ id: p.id, name: p.name }));
}

export async function listProgramsForActor(actor: PortalActor): Promise<PortalAiProgram[]> {
  if (actor.companyScope.length === 0) return [];
  // Live programmes only: archived programs are hidden from the portal. Each
  // read raises when it fails, because an empty list says there are none.
  const rows = mustRows(await liveProgramsOfCompanies(actor.companyScope), "[portal] programs") as Array<{
    id: string;
    company_id: string;
    name: string;
    status: ProgramStatus;
    created_at: string;
  }>;
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const [plans, docs] = await Promise.all([
    portalRead(actor, "program_plans", "id, ai_program_id, title, method, brief_html, created_at")
      .in("ai_program_id", ids)
      .order("created_at", { ascending: true }),
    documentsOfPrograms(ids),
  ]);

  const planRows = mustRows(plans, "[portal] program plans") as unknown as Array<{
    id: string;
    ai_program_id: string;
    title: string;
    method: ProgramMethod;
    brief_html: string | null;
    created_at: string;
  }>;
  const docRows = mustRows(docs, "[portal] program documents") as Array<{
    id: string;
    ai_program_id: string;
    filename: string;
    size_bytes: number | null;
    uploaded_by: string | null;
    created_at: string;
  }>;

  const labels = await uploaderLabels(docRows.map((d) => d.uploaded_by));
  return rows.map((r) => ({
    id: r.id,
    companyId: r.company_id,
    name: r.name,
    status: r.status,
    createdAt: r.created_at,
    plans: planRows
      .filter((p) => p.ai_program_id === r.id)
      .map((p) => ({
        id: p.id,
        title: p.title,
        method: p.method,
        hasBrief: !!p.brief_html,
        createdAt: p.created_at,
      })),
    documents: docRows
      .filter((d) => d.ai_program_id === r.id)
      .map((d) => ({
        id: d.id,
        filename: d.filename,
        sizeBytes: d.size_bytes,
        uploadedBy: d.uploaded_by,
        uploaderName: d.uploaded_by ? (labels.get(d.uploaded_by.toLowerCase()) ?? null) : null,
        createdAt: d.created_at,
      })),
  }));
}

export async function getProgramForActor(actor: PortalActor, programId: string): Promise<PortalAiProgram | null> {
  if (!(await ownedProgram(actor, programId))) return null;
  const all = await listProgramsForActor(actor);
  return all.find((p) => p.id === programId) ?? null;
}

// Both add paths start here: create the program + its plan row in one shot.
// Upload plans get a null brief (documents live in program_documents); chat
// plans carry the assembled 5Ds brief HTML.
async function createProgramWithPlan(
  actor: PortalActor,
  input: { companyId?: string; name: string; method: ProgramMethod; briefHtml?: string },
): Promise<Result<{ programId: string; planId: string }>> {
  const name = input.name?.trim();
  if (!name) return { ok: false, error: "Name your AI program." };
  const companyId = resolveCompanyId(actor, input.companyId);
  if (!companyId) return { ok: false, error: "Pick which company this program is for." };
  if (!canContribute(actor, companyId)) return { ok: false, error: ROLE_DENIED };

  const { data: prog, error: progErr } = await openProgram({ companyId, name, createdBy: actor.email });
  if (progErr || !prog) return { ok: false, error: "Couldn't create the program. Please try again." };

  const { data: plan, error: planErr } = await insertProgramPlan(actor, {
    ai_program_id: prog.id,
    title: name,
    method: input.method,
    brief_html: input.briefHtml ?? null,
    created_by: actor.email,
  });
  if (planErr || !plan) {
    await discardProgram(prog.id); // don't orphan
    return { ok: false, error: "Couldn't create the plan. Please try again." };
  }

  // Every program gets a workboard by default. A board failure must not undo
  // the program the client just created, so it is logged and the program stands.
  const board = await ensureProgramBoard({ id: prog.id, name, companyId });
  if (!board.ok) console.error(`createProgramWithPlan: default board failed for ${prog.id}: ${board.error}`);

  return { ok: true, programId: prog.id, planId: plan.id };
}

export function createUploadProgram(
  actor: PortalActor,
  input: { companyId?: string; name: string },
): Promise<Result<{ programId: string; planId: string }>> {
  return createProgramWithPlan(actor, { ...input, method: "upload" });
}

export function saveChatPlan(
  actor: PortalActor,
  input: { companyId?: string; name: string; briefHtml: string },
): Promise<Result<{ programId: string; planId: string }>> {
  const html = input.briefHtml?.trim();
  if (!html) return Promise.resolve({ ok: false, error: "The plan brief is empty." });
  return createProgramWithPlan(actor, { ...input, method: "chat", briefHtml: html });
}

// Step 1 of direct-to-storage upload: a one-shot signed upload URL. The file
// never passes through the serverless function (Vercel caps bodies at 4.5MB).
export async function signedProgramUpload(
  actor: PortalActor,
  input: { programId: string; filename: string },
): Promise<Result<{ signedUrl: string; path: string }>> {
  const owned = await ownedProgram(actor, input.programId);
  if (!owned) return { ok: false, error: "Program not found." };
  if (!canContribute(actor, owned.companyId)) return { ok: false, error: ROLE_DENIED };
  return createSignedDocumentUpload({ companyId: owned.companyId, programId: input.programId, filename: input.filename });
}

// Step 2: record the object the client just uploaded. The path comes from the
// browser, so a refusal here leaves the object it names alone.
export async function recordProgramDocument(
  actor: PortalActor,
  input: { programId: string; path: string; filename: string; sizeBytes: number | null },
): Promise<Result> {
  const owned = await ownedProgram(actor, input.programId);
  if (!owned) return { ok: false, error: "Program not found." };
  if (!canContribute(actor, owned.companyId)) return { ok: false, error: ROLE_DENIED };
  // Path guard: the object must sit under this program's prefix.
  if (!input.path.startsWith(`company/${owned.companyId}/program/${input.programId}/`)) {
    return { ok: false, error: "Invalid upload path." };
  }
  const saved = await recordDocument({
    companyId: owned.companyId, // documents are company-owned; the program is a tag
    programId: input.programId,
    path: input.path,
    filename: input.filename,
    sizeBytes: input.sizeBytes,
    uploadedBy: actor.email,
  });
  return saved.ok ? { ok: true } : saved;
}

export async function getPlanBriefForActor(actor: PortalActor, planId: string): Promise<string | null> {
  if (actor.companyScope.length === 0) return null;
  const { data, error } = await portalRead(actor, "program_plans", "brief_html").eq("id", planId).maybeSingle();
  if (error) throw new ReadFailure("[portal] plan brief", error.message);
  return (data as unknown as { brief_html: string | null } | null)?.brief_html ?? null;
}

// A short-lived signed download URL for a private document, IDOR-guarded on the
// owning company (documents are company-owned; the program tag is optional).
export async function signedDocumentDownload(actor: PortalActor, documentId: string): Promise<Result<{ url: string; filename: string }>> {
  if (actor.companyScope.length === 0) return { ok: false, error: "Not found." };
  // getDocumentRow logs a failed read and answers null, as this did itself.
  const row = await getDocumentRow(documentId);
  if (!row || !actor.companyScope.includes(row.companyId)) return { ok: false, error: "Not found." };
  if (!row.storagePath) {
    return row.url ? { ok: true, url: row.url, filename: row.filename } : { ok: false, error: "Not found." };
  }

  const signed = await signedDownloadForPath(row.storagePath, row.filename);
  return signed.ok ? { ok: true, url: signed.url, filename: row.filename } : signed;
}
