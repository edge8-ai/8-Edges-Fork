// /api/academy/media/<course>/<file>: a narration the connector made
// (lib/course/narrate.ts), played by the course's films. The media in a
// course's own folder (public/academy/<slug>/) is served by the app as any
// public file and never comes here; lib/course/media.ts says which is which.
//
// Only someone who may learn in the Academy is answered. A file's name carries
// a mark of the words it reads, so a name always means the same sound and a
// browser may keep it for good. Safari will not play sound from an address
// that cannot answer for a part of the file, so a Range request is honoured.
import { getAccess } from "@/kernel/identity/access-request";
import { keptBytes } from "@/entities/academy/data/course-store";
import { isKeptMedia, partOf } from "@/entities/academy/lib/course/media";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const says = (status: number, text: string, headers: Record<string, string> = {}) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...headers } });

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; file: string }> }): Promise<Response> {
  // The Academy's own permission (ADR 0013): the one its course pages ask for.
  if (!(await getAccess())?.may("academy.learn")) return says(401, "Sign in to the Academy to play this.");
  const { slug, file } = await params;
  const bytes = SLUG.test(slug) && isKeptMedia(file) ? await keptBytes(slug, file) : null;
  if (!bytes) return says(404, "There is no such narration.");

  const headers = { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=31536000, immutable" };
  const range = request.headers.get("range");
  if (!range) return new Response(Buffer.from(bytes), { headers: { ...headers, "Content-Length": String(bytes.length) } });
  const part = partOf(range, bytes.length);
  if (!part) return says(416, "That part is not in this file.", { "Content-Range": `bytes */${bytes.length}` });
  return new Response(Buffer.from(bytes.subarray(part.first, part.last + 1)), {
    status: 206,
    headers: { ...headers, "Content-Length": String(part.last - part.first + 1), "Content-Range": `bytes ${part.first}-${part.last}/${bytes.length}` },
  });
}
