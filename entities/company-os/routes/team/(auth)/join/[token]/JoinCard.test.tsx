import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// I2.299.4. The join page's card in each state, with the words the approved
// prototype shows (JoinForm, JoinSent, JoinRefused). There is no
// @testing-library/react in this repo, so each state is rendered with
// react-dom/server from the state the page would hand it.
vi.mock("@/entities/company-os/lib/join-actions", () => ({
  submitJoinAction: async () => ({ ok: true, sentTo: "" }),
  finishJoinAction: async () => ({ ok: false, error: "", code: "failed" }),
}));

import { JoinCard } from "./JoinCard";

const TOKEN = "q7Rw2kVx9mTzL4pBn8sYe3q7Rw2kVx9mTzL4pBn8sYe";
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("the join page's card", () => {
  it("asks for a name and a work email, naming the domains the link accepts", () => {
    const html = renderToStaticMarkup(<JoinCard token={TOKEN} initial={{ screen: "form", domains: ["example.com", "example.org"] }} />);
    const words = text(html);
    expect(words).toContain("Edge8 Team");
    expect(words).toContain("Join your team workspace.");
    expect(words).toContain("Enter your name and work email. We will email you a link to set your password and finish joining.");
    expect(words).toContain("Only @example.com or @example.org email addresses can join with this link.");
    expect(html).toMatch(/autocomplete="name"/i);
    expect(html).toContain('placeholder="you@example.com"');
    expect(words).toContain("Email me a link");
    expect(html).toContain('href="/team/login"');
    expect(words).toContain("Already on the team? Sign in");
  });

  it("says where the email went and for how long it works", () => {
    const words = text(renderToStaticMarkup(<JoinCard token={TOKEN} initial={{ screen: "sent", domains: ["example.com"], email: "jordan.lee@example.com" }} />));
    expect(words).toContain("Check your email.");
    expect(words).toContain("We sent a link to jordan.lee@example.com . Open it within an hour to set your password and finish joining.");
    // Story 22: "Use a different email" is also how to have it sent again.
    expect(words).toContain(
      "Nothing is set up until you open it. Did not get it? Look in spam, or press Use a different email to send it again: to the same address after 10 minutes, or to another one now.",
    );
    expect(words).toContain("Use a different email");
  });

  it("gives the one refusal, whatever the reason", () => {
    const html = renderToStaticMarkup(<JoinCard token="" initial={{ screen: "refused" }} />);
    const words = text(html);
    expect(words).toContain("This link no longer works.");
    expect(words).toContain("It may have expired or been turned off, or this email cannot join with it.");
    expect(words).toContain("Ask the person who shared it for a new link, or for an invitation to your email.");
    expect(words).toContain("Sign in instead");
    expect(html).not.toContain("<form");
  });

  it("tells someone already on the team to sign in", () => {
    const words = text(renderToStaticMarkup(<JoinCard token={TOKEN} initial={{ screen: "member" }} />));
    expect(words).toContain("You are already on the team. Sign in to open your workspace.");
    expect(words).toContain("Sign in");
  });

  it("opens the emailed link on one button, which makes nothing until it is pressed", () => {
    const words = text(
      renderToStaticMarkup(<JoinCard token={TOKEN} initial={{ screen: "finish", sealed: "sealed-token", email: "jordan.lee@example.com", fullName: "Jordan Lee" }} />),
    );
    expect(words).toContain("You are joining as Jordan Lee with jordan.lee@example.com .");
    expect(words).toContain("Finish joining");
  });
});
