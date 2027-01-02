// Where a course's media is. Two places:
//
// - the course's folder in the app's code (public/academy/<slug>/), for the
//   files whoever looks after the app puts there: a video, a narration made
//   by hand;
// - the connector's own keeping (../../data/course-store.ts), for the narration
//   it makes itself (./narrate.ts). The connector cannot write into the app's code.
//
// A file's name says which: the connector's narration is always
// voice-<film id>-<mark>.mp3, where the mark is made from the words it reads.
// So a film whose words change gets a file with another name, and what
// learners hear from the published course is never written over by a draft.
// Nothing here needs a server, so the course screens read it too.

/** The name of a narration the connector made: voice-<film id>-<twelve hex digits>.mp3. */
export const KEPT_MEDIA = /^voice-[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{12}\.mp3$/;

/** Whether a media file is one the connector keeps, not one in the course's folder. */
export const isKeptMedia = (name: string): boolean => KEPT_MEDIA.test(name);

/** The address a course's media file is played from. */
export const mediaAddress = (slug: string, file: string): string => (isKeptMedia(file) ? `/api/academy/media/${slug}/${file}` : `/academy/${slug}/${file}`);

/** The part of a file a Range header asks for: first and last byte. null when it asks for nothing this file has. */
export function partOf(range: string, size: number): { first: number; last: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  // "-500" is the last 500 bytes; "500-" is from byte 500 to the end.
  const first = m[1] === "" ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  const last = m[1] === "" || m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  return first <= last && first < size ? { first, last } : null;
}
