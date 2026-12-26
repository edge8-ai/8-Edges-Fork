// Whether a link points at a page this build does not serve (I2.316.3).
//
// An entity's permissions.ts declares its pages whether or not the deployment
// mounts them, so mayOpenPath alone lets a search hit or an approval link
// through to a 404. scripts/gen-deployment.mjs writes what the deployment hides
// to unmounted-routes.json, and whatever builds a link from data asks here.
import { routeGone } from "@/kernel/shell/nav";
import unmounted from "./unmounted-routes.json";

const gone = routeGone(unmounted.routes, unmounted.pages);

/** Whether `href` (a path, or an absolute URL read by its path) opens a page this build does not serve. */
export function isUnmounted(href: string): boolean {
  return gone(href.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "").split("#")[0]);
}
