# ADR 0038 — A join link's token is the guard for its two public steps

Date: 2026-12-02. Status: accepted.

Every page and exported server action opens with a person guard (`requirePermission`,
`requirePortalPermission` or `boardActorFor`, inline per ADR 0007). A join link breaks that on
purpose: whoever opens one has no session and no person yet, so neither the join form's submit
nor the verify step behind its email can name a person to check. We decided that the join
link's token is the guard for those two steps and for nothing else. Both open with
`requireJoinLink(token)`, which refuses before any read or write when the link is unknown,
revoked, expired or used up. Everything after it re-checks the facts the token cannot vouch
for: the email's domain is one the link allows, the email does not belong to someone who has
left the team, and (on verify) the signed token holding the joiner's email and name is
genuine and unexpired. The joiner only gets a person guard after verify, as the `pre_start`
team member that step creates.

Public actions behind a token are not new (the login flows, bearer-token work submissions and
the access-code gates sit on `scripts/action-auth-allowlist.json`). What is new is that these
two actions create a person and give them the Team surface. That is why the decision is
recorded here rather than left as an allowlist line.

## Considered options

- **A person guard on verify only.** This leaves submit without any guard, so anyone could make
  the app send email to any address. Rejected.
- **An "anonymous" atom in the permission registry**, held by nobody and checked by
  `requirePermission`. This would keep the guard-first rule on paper, but it would suggest that
  anonymous access is something a role can be granted, and Settings → Access would offer it.
  Rejected.
## Consequences

- The two actions go on `scripts/action-auth-allowlist.json`, each with a reason naming this
  ADR. `scripts/check-action-auth.mjs` keeps failing any other ungated action, and fails these
  entries if they go stale.
- Only a hash of the token is stored. A link's URL can be copied once, when it is made. A lost
  link is revoked and replaced.
- The domain list, the short expiry and the cap are what the token's power rests on. Any change
  that loosens them widens who can reach the Team surface, and gets the privacy-boundaries
  question before it merges.

## Note, 2026-12-03: the leaver check runs at Finish only

The decision above lists "the email does not belong to someone who has left the team" among the
facts re-checked after the token. In the build that check, and every other check of who an email
already is, runs on verify (Finish) only; submit checks the domain and the throttle and nothing
about the person. Were submit to read who the email is, its answers would differ by person (staff
told to sign in, a leaver refused, a stranger sent an email), and the form would tell anyone who
types an address whether it belongs to staff or a leaver. At Finish the person has proven they
own the address, so the answer tells them nothing new. A leaver who submits is sent the email
and refused when they open it, and nothing is written in between.
