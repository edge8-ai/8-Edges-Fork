"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/kernel/identity/access-request";
import { requireTeamMember } from "@/kernel/identity/team-auth";
import { peopleMetadata } from "@/kernel/data/people";
import { orError } from "@/kernel/data/read";
import { updatePeople } from "@/kernel/identity/writes";
import type { Json } from "@/kernel/data/supabase/database.types";
import { tickOwnOnboardingTask } from "@/entities/onboarding";
import type { Result } from "@/kernel/data/result";

// Stamp the actor's own onboarding as done (or clear it, to replay the tour).
// Self-scoped: writes only the actor's own person row.
export async function setOnboardingDone(done: boolean): Promise<Result> {
  await requirePermission("surface.team");
  const actor = await requireTeamMember();
  // The whole record is written back, so a failed read stops the save. Started
  // from nothing, it would wipe the certifications, the personal address and
  // everything else kept there.
  const read = await orError(peopleMetadata([actor.personId]));
  if (read.error) {
    console.error("[team/actions] people", read.error);
    return { ok: false, error: "Could not save that. Try again." };
  }
  const current = read.data.get(actor.personId)?.metadata as Record<string, Json> | null | undefined;
  const metadata = { ...current, onboarding_completed_at: done ? new Date().toISOString() : null };
  const { error: writeError } = await updatePeople({ metadata, updated_at: new Date().toISOString() })
    .eq("id", actor.personId);
  if (writeError) {
    console.error("[team/actions] people", writeError);
    return { ok: false, error: "Could not save that. Try again." };
  }
  revalidatePath("/team");
  return { ok: true };
}

// A new hire ticking an item on their own onboarding plan from the /team home.
// Self-scoped twice over: onboarding's command filters the write to the actor's
// own team member id, so a manager's wider read scope never reaches a report's
// checklist here.
export async function toggleMyOnboardingTask(taskId: string, done: boolean): Promise<Result> {
  await requirePermission("surface.team");
  const actor = await requireTeamMember();
  if (!taskId) return { ok: false, error: "Missing task." };
  const { error } = await tickOwnOnboardingTask(taskId, actor.teamMemberId, done);
  if (error) return { ok: false, error: "Could not update the task." };
  revalidatePath("/team");
  return { ok: true };
}
