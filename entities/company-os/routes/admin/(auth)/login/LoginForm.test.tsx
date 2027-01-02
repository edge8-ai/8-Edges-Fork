import { describe, it, expect, vi } from "vitest";
import type { JSX } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The three login pages are thin wrappers over kernel/ui/LoginForm. This test
// pins what this surface asks for — the screen it opens on, its labels and its
// post-sign-in redirect — so a change to the shared form cannot quietly alter
// this entity's page. There is no @testing-library/react in this repo, so the
// form is rendered with react-dom/server, which exercises the real component.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/kernel/data/supabase/browser", () => ({ createBrowserSupabase: () => ({}) }));
vi.mock("./actions", () => ({
  requestSignInLink: async () => {},
  requestPasswordReset: async () => {},
}));

import { LoginForm } from "./LoginForm";
import AdminLoginPage from "./page";
import { type LoginFormProps } from "@/kernel/ui/LoginForm";

// The props the wrapper hands the shared form, without rendering it.
function propsOf(Wrapper: () => JSX.Element): LoginFormProps {
  return (Wrapper() as unknown as { props: LoginFormProps }).props;
}

describe("/admin/login", () => {
  const html = renderToStaticMarkup(<LoginForm />);
  const props = propsOf(() => LoginForm({}));

  it("opens on the password screen", () => {
    expect(props.defaultMode).toBe("password");
    expect(html).toContain(">Sign in</button>");
    expect(html).toContain(">Email me a sign-in link</button>");
  });

  it("labels the fields Email and Password, with the reset link on the label row", () => {
    expect(html).toContain('<label class="admin-label" for="email">Email</label>');
    expect(html).toContain('<label class="admin-label" for="password">Password</label>');
    expect(html).toContain('<button type="button" class="admin-auth-link">Forgot password?</button>');
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain('autoComplete="current-password"');
  });

  // Every signed-out visit outside /team and /portal lands here, and the link
  // action emails admins only, so the page must say so rather than leave a team
  // member waiting for a link that never comes. The notices stay conditional, so
  // they still reveal nothing about whether an address has an account.
  it("says it is the admin sign-in, and that only admins get a link", () => {
    expect(renderToStaticMarkup(<AdminLoginPage />)).toContain("Admin sign-in. Only admins can sign in here.");
    expect(props.linkPrompt).toMatch(/^Admins only\./);
    expect(props.linkSentMessage("a@b.co")).toBe(
      "If a@b.co is an admin, a sign-in link is on its way. Check your email and press the button in it to sign in. Only admins get a link from this page.",
    );
    expect(props.resetSentMessage("a@b.co")).toContain("Only admins get a link from this page.");
  });

  it("honours ?redirect= only onto our own surfaces", () => {
    const resolve = props.redirectTo as (params: URLSearchParams) => string;
    expect(resolve(new URLSearchParams(""))).toBe("/admin");
    expect(resolve(new URLSearchParams("redirect=/admin/crm"))).toBe("/admin/crm");
    expect(resolve(new URLSearchParams("redirect=https://evil.example/x"))).toBe("/admin");
  });
});
