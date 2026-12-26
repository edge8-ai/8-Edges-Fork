// Picking or changing where an opportunity came from. It may arrive with no
// source, and a stage can be made to wait until someone picks one. A pick can
// change later, never to blank.

/** The stage gate's line while the source is blank. */
export const SOURCE_NEEDED = "Add the source.";

/** The stage gate's line while a referral source has no one named as referring them. */
export const REFERRER_NEEDED = "Add who referred them.";

/** Whether a refusal asks for the source or who referred them, so a dialog with no field for either can say where to set them. */
export function asksSource(blocks: readonly string[]): boolean {
  return blocks.some((block) => block === SOURCE_NEEDED || block === REFERRER_NEEDED);
}

/**
 * A pick as it is saved: a source on the profile's list is required, a referral source needs who
 * referred them, and any other source drops a referrer typed earlier.
 */
export function checkSourcePick(
  pick: { source: string; referrer: string },
  sources: readonly { name: string; needsReferrer: boolean }[],
): { ok: true; source: string; referrer: string | null } | { ok: false; error: string } {
  const name = pick.source.trim();
  const source = sources.find((s) => s.name === name);
  if (!source) return { ok: false, error: name === "" ? "Pick a source." : "Pick a source from the list." };
  if (!source.needsReferrer) return { ok: true, source: name, referrer: null };
  const referrer = pick.referrer.trim();
  if (referrer === "") return { ok: false, error: REFERRER_NEEDED };
  return { ok: true, source: name, referrer };
}

function said(source: string, referrer: string | null): string {
  return referrer ? `${source} (referred by ${referrer})` : source;
}

/**
 * The activity line for a pick: "Source set: Website" the first time, "Source changed: Phone →
 * Website" after. Null when nothing changed.
 */
export function sourceChangeNote(
  before: { source: string | null; referrer: string | null },
  after: { source: string; referrer: string | null },
): string | null {
  const was = before.source?.trim() ? said(before.source.trim(), before.referrer?.trim() || null) : null;
  const now = said(after.source, after.referrer);
  if (was === now) return null;
  return was ? `Source changed: ${was} → ${now}` : `Source set: ${now}`;
}
