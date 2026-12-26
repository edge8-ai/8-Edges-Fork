// What `app/` needs to mount this entity's routes and cannot derive: the
// route-segment config, which Next reads from the file under app/ and would
// not see through a re-export (scripts/gen-app-mounts.mjs).
import type { RouteMounts } from "@/kernel/config/route-mount";

/** @generator */
export const mounts: RouteMounts = {
  // A round of narration runs for under a minute (lib/course/narrate.ts); this is the room above it.
  "api/academy/mcp/route": {
    segment: { runtime: "nodejs", dynamic: "force-dynamic", maxDuration: 90 },
  },
  "api/academy/mcp/resource/route": {
    segment: { runtime: "nodejs", dynamic: "force-dynamic" },
  },
  "api/academy/media/[slug]/[file]/route": {
    segment: { runtime: "nodejs", dynamic: "force-dynamic" },
  },
};
