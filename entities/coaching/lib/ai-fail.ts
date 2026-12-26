import { companyOs } from "@/kernel/data/supabase";

export type Err = { ok: false; error: string };

// Every generator records its failure on the meeting row before returning, so the
// screen can show why the last run failed. The update's own error cannot reach
// the caller (the generator's error is the one that matters), so it is logged.
export async function failMeeting(meetingId: string, error: string): Promise<Err> {
  const { error: updateError } = await companyOs
    .from("coaching_one_on_ones")
    .update({ ai_error: error.slice(0, 500), updated_at: new Date().toISOString() })
    .eq("id", meetingId);
  if (updateError) {
    console.error("[coaching] failed to record ai_error", meetingId, updateError.message);
  }
  return { ok: false, error };
}
