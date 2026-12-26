import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSessionlessPath } from "@/kernel/identity/sessionless-paths";
import { isPageLoad, PRACTICE_COOKIE, PRACTICE_COOKIE_OPTIONS, slidePracticeCookie } from "@/kernel/identity/practice-cookie";
import { passwordGate } from "@/kernel/identity/temporary-password";
import { firstPartyUser } from "@/kernel/identity/oauth-client-token";
import { SURFACE_HEADER, surfaceOf } from "@/kernel/shell/surface-shared";

// Coarse gate for /admin/*, /team/* and /portal/*: refreshes the Supabase session
// cookie and bounces unauthenticated requests to the right login page. This is
// defense-in-depth and UX, NOT the security boundary — requireAdmin() /
// requireTeamMember() in the layouts and every server action do the authoritative
// session + authorization check (the proxy cannot gate server actions or RSC
// data fetches by itself).
//
// middleware.ts until Next 16 renamed the file and the function to proxy
// (B.18.3). A proxy always runs on the Node.js runtime, where middleware ran on
// the edge; Next refuses a `runtime` export here, so there is none. The
// behaviour is unchanged and app/__tests__/proxy.test.ts holds it.
export async function proxy(request: NextRequest) {
  // Read before the session client below may rewrite the request's cookies.
  const practiceCookie = request.cookies.get(PRACTICE_COOKIE)?.value;
  /**
   * Moves a live practice session's lapse time on, or clears a lapsed one when
   * a whole page loads. A change sent from a page keeps a lapsed cookie, which
   * the resolver then refuses (kernel/identity/practice.ts).
   */
  const withPracticeCookie = (response: NextResponse, userId: string | null): NextResponse => {
    const pageLoad = isPageLoad(request.method, request.headers.get("sec-fetch-dest"));
    const next = slidePracticeCookie(practiceCookie, Date.now(), { pageLoad, userId });
    if (next && "clear" in next) response.cookies.set(PRACTICE_COOKIE, "", { ...PRACTICE_COOKIE_OPTIONS, maxAge: 0 });
    else if (next) response.cookies.set(PRACTICE_COOKIE, next.set, PRACTICE_COOKIE_OPTIONS);
    return response;
  };

  const { pathname, search } = request.nextUrl;

  // Screens served on both /admin and /team (the Revenue section) build their
  // links from this header; see kernel/shell/surface-shared.ts. It is set on
  // the forwarded request before any early return, so every page render sees it.
  request.headers.set(SURFACE_HEADER, surfaceOf(pathname));

  // The auth pages and callbacks must stay reachable without a session; the
  // list and the reasons are in kernel/identity/sessionless-paths.ts, held
  // against the (auth) route groups by its test.
  if (isSessionlessPath(pathname)) return withPracticeCookie(NextResponse.next({ request }), null);

  // Each surface has its own login page.
  const loginPath = pathname.startsWith("/team")
    ? "/team/login"
    : pathname.startsWith("/portal")
      ? "/portal/login"
      : "/admin/login";

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // If auth isn't configured, pass through so marketing/preview builds still work.
  if (!url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  try {
    // Touching getUser() refreshes the session cookie when needed. A session
    // holding an OAuth client's token is not a sign-in (MCP.1).
    const user = await firstPartyUser(supabase);

    if (!user) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = loginPath;
      loginUrl.search = `?redirect=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(loginUrl);
    }

    // An account on a temporary password (issued when the instance cannot send
    // email) reaches only its password page, and is signed out once the
    // password has expired unused (kernel/identity/temporary-password.ts). The
    // redirect carries the cookies getUser() refreshed and signOut() cleared.
    const gate = passwordGate(user, pathname);
    if (gate) {
      if (gate.signOut) await supabase.auth.signOut();
      const target = request.nextUrl.clone();
      target.pathname = gate.redirect;
      target.search = gate.signOut ? "?expired=1" : "";
      const redirect = NextResponse.redirect(target);
      response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
      return redirect;
    }

    return withPracticeCookie(response, user.id);
  } catch {
    // Auth backend unreachable or misconfigured: fail safe to the login page
    // rather than 500-ing all of /admin or /team. requireAdmin() /
    // requireTeamMember() still gate every server action and RSC data fetch, so
    // this never weakens the boundary.
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = loginPath;
    loginUrl.search = `?redirect=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(loginUrl);
  }
}

export const config = {
  matcher: ["/admin/:path*", "/team/:path*", "/portal/:path*"],
};
