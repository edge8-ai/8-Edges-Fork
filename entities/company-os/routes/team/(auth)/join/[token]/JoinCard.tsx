"use client";

// The join page's card (I2.299.4): the team sign-in card in five states. The
// form asks for a name and a work email; "check your email" says where the link
// went and for how long; the one refusal is the same for every reason; "already
// on the team" appears only after the emailed link is opened; and the finishing
// card is what that link opens, with the one button that makes the joiner.
// Nothing here decides who may join: the two actions answer, and the words come
// from join-plan.ts so the page and the planner say the same thing.
import { useState, useTransition } from "react";
import { finishJoinAction, submitJoinAction } from "@/entities/company-os/lib/join-actions";
import {
  ALREADY_ON_TEAM,
  domainHint,
  JOIN_EMAIL_EVERY_MINUTES,
  JOIN_REFUSAL_BODY,
  JOIN_REFUSAL_HEAD,
  screenFor,
  type JoinFailure,
} from "@/entities/company-os/lib/join-plan";

export type JoinScreen =
  | { screen: "form"; domains: string[] }
  | { screen: "sent"; domains: string[]; email: string }
  | { screen: "refused" }
  | { screen: "member" }
  | { screen: "finish"; sealed: string; email: string; fullName: string };

const SIGN_IN = "/team/login";

function MailIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 4.5h12v8H2z M2 5l6 4.5L14 5" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinejoin="round" />
    </svg>
  );
}

export function JoinCard({ token, initial }: { token: string; initial: JoinScreen }) {
  const [view, setView] = useState<JoinScreen>(initial);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // An answer that is not "sent" or "joined": the refusal and "already on the
  // team" take the whole card; anything else (a field, a failed send) stays
  // inline. The card is chosen by the answer's code, not its words.
  function answer(failure: JoinFailure) {
    const screen = screenFor(failure.code);
    if (screen === "form") setError(failure.error);
    else setView(screen === "refused" ? { screen: "refused" } : { screen: "member" });
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (view.screen !== "form") return;
    const domains = view.domains;
    setError(null);
    startTransition(async () => {
      const res = await submitJoinAction(token, { fullName, email });
      if (res.ok) setView({ screen: "sent", domains, email: res.sentTo });
      else answer(res);
    });
  }

  function finish() {
    if (view.screen !== "finish") return;
    const sealed = view.sealed;
    setError(null);
    startTransition(async () => {
      const res = await finishJoinAction(token, sealed);
      // A full navigation, so the auth callback's session cookie is set before
      // the set-password page asks for it.
      if (res.ok) window.location.assign(res.next);
      else answer(res);
    });
  }

  const alert = error ? <div className="admin-alert admin-alert--err">{error}</div> : null;

  return (
    <main className="admin-auth">
      <div className="admin-auth-card">
        <div className="admin-auth-brand">Edge8 Team</div>

        {view.screen === "form" && (
          <>
            <p className="admin-auth-sub">Join your team workspace.</p>
            <p className="admin-auth-sub">Enter your name and work email. We will email you a link to set your password and finish joining.</p>
            <div className="admin-join-note">
              <MailIcon />
              <span>{domainHint(view.domains)}</span>
            </div>
            <form className="admin-form" onSubmit={submit}>
              {alert}
              <div className="admin-field">
                <label className="admin-label" htmlFor="join-name">Full name</label>
                <input
                  id="join-name"
                  className="admin-input"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label className="admin-label" htmlFor="join-email">Work email</label>
                <input
                  id="join-email"
                  className="admin-input"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder={view.domains[0] ? `you@${view.domains[0]}` : undefined}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="admin-join-actions">
                <button type="submit" className="admin-btn admin-btn--primary" disabled={pending}>
                  {pending ? "Sending…" : "Email me a link"}
                </button>
                <a className="admin-btn" href={SIGN_IN}>Already on the team? Sign in</a>
              </div>
            </form>
          </>
        )}

        {view.screen === "sent" && (
          <>
            <p className="admin-auth-sub">Check your email.</p>
            <div className="admin-alert admin-alert--ok admin-join-sent">
              <MailIcon />
              <span>
                We sent a link to <strong>{view.email}</strong>. Open it within an hour to set your password and finish joining.
              </span>
            </div>
            <p className="admin-auth-sub">
              Nothing is set up until you open it. Did not get it? Look in spam, or press Use a different email to send it again: to the same
              address after {JOIN_EMAIL_EVERY_MINUTES} minutes, or to another one now.
            </p>
            <div className="admin-join-actions">
              <button type="button" className="admin-btn" onClick={() => setView({ screen: "form", domains: view.domains })}>
                Use a different email
              </button>
            </div>
          </>
        )}

        {view.screen === "refused" && (
          <>
            <p className="admin-auth-sub">{JOIN_REFUSAL_HEAD}</p>
            <div className="admin-alert admin-alert--warn admin-join-box">{JOIN_REFUSAL_BODY}</div>
            <p className="admin-auth-sub">Ask the person who shared it for a new link, or for an invitation to your email.</p>
            <div className="admin-join-actions">
              <a className="admin-btn" href={SIGN_IN}>Sign in instead</a>
            </div>
          </>
        )}

        {view.screen === "member" && (
          <>
            <p className="admin-auth-sub">{ALREADY_ON_TEAM}</p>
            <div className="admin-join-actions">
              <a className="admin-btn admin-btn--primary" href={SIGN_IN}>Sign in</a>
            </div>
          </>
        )}

        {view.screen === "finish" && (
          <>
            <p className="admin-auth-sub">Finish joining your team workspace.</p>
            <p className="admin-auth-sub">
              You are joining as <strong>{view.fullName}</strong> with <strong>{view.email}</strong>. Press the button to finish, then choose your password.
            </p>
            {alert}
            <div className="admin-join-actions">
              <button type="button" className="admin-btn admin-btn--primary" onClick={finish} disabled={pending}>
                {pending ? "Finishing…" : "Finish joining"}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
