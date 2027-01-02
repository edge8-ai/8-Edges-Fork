# Edge8 Data Dictionary

Purpose: context for AI agents and engineers so that any new application can decide whether an existing table serves it or a new table is needed. Meaning (grain, origin, usage, reuse rules) is written by humans and reviewed like code. Facts (rows, reads, writes) are stamped from the live database and never hand-edited.

This file is the single source of truth. `scripts/data-dictionary/generate.mjs` emits the `COMMENT ON` migration, the lookup index in `.claude/skills/data-dictionary/SKILL.md`, and the Dictionary tab in `public/workflows/private/e8/data-atlas.html`. Edit here, then regenerate; never hand-edit the generated artifacts.

State documented: repo main as of 28 Aug 2026 — the live database (the linked Supabase project, schemas `company_os` + `htt`) plus the five pending rename/drop migrations (`20260828120100`–`120500`). Evidence numbers stamped 28 Aug 2026 from live counters (activity since table creation; renamed tables keep their history). `TODO(owner)` marks statements that need confirmation from whoever owns that area.

---

## Decision rules for agents

Read these before creating any table.

1. Search this dictionary's index by business term and synonyms before designing a new table. If an existing table has the same entity at the same grain, extend it (columns, or `metadata` jsonb for experiments); do not create a sibling.
2. Never write to a table marked "superseded" or "dead" below. Use the named replacement.
3. Anything involving a human references `people.id`. Anything involving an organization references `companies.id`. Do not store names, emails, or org names as plain text columns in new tables.
4. Money columns follow the house pattern: `amount_cents` (int8) + `currency` + `amount_usd_cents` + `fx_rate` where FX applies. Never floats, never a bare `amount`.
5. Soft delete via `archived_at` / `archived_by`. No hard deletes of business records.
6. Sensitive personal data goes in a dedicated `_sensitive` table with its own lockdown (RLS on, no policies, service-role only, revoked from the chatbot reader roles, app-gated by canViewSensitive), never as columns on the main entity. Precedents: `people_sensitive`, `candidate_sensitive`, `compensation_sensitive`.
7. Data owned by an external system (QuickBooks, Stripe, a partner platform) is mirrored, not mastered: carry `source`, `external_id`, `synced_at`, and treat the external system as truth.
8. A new table ships in the same PR as: its dictionary entry here, `COMMENT ON` statements for the table and every column, and FKs into the spine. CI enforces this (the data-dictionary steps of the `gates` job in `.github/workflows/ci.yml`).
9. Column comments for enums end with the deterministic suffix: `Valid values: [a, b, c]`.
10. Trust the stamped evidence lines over prose; if they disagree, the prose is stale — fix it.
11. Renames and drops ship with the code that references them (see the deploy-coupling notes in recent migrations) and update this file in the same PR.

## Entry format (parsed by the generator — keep field names exact)

```
### schema.table_name
One row is: <grain, one sentence — becomes the table comment>
Bucket: <master|transactional|other> · <group>
Tier: <1 spine | 2 stage engine | 3 support>
Status: <active | waiting | hold | superseded | dead>
Origin: <who/what writes it; note what never writes it>
Usage: <who reads it; cite evidence>
Reuse: <when a new feature should use this table, and how>
Do not: <known wrong uses; superseded siblings>
Columns:
- column_name: <meaning — becomes the column comment. Enums end with "Valid values: [...]">
Evidence: <generated line>
```

---

## Tier 1 — the spine

### company_os.people
One row is: one human the company has ever touched — staff, client contact, candidate who converted, event attendee, AIO participant once the bridge lands.
Bucket: master · People & org structure
Tier: 1 spine
Status: active
Origin: portal HR flows, recruiting conversion, event and inquiry capture. No external sync writes it today; the planned AIO bridge will upsert participants keyed via a platform-identity mapping table (recreate it when the bridge is built; the original `platform_identities` was dropped 27 Aug 2026 as unreferenced).
Usage: the hottest table in the database — 88 tables reference `people.id`; read by the portal, careers site, coaching, HTT attribution, leave, surveys.
Reuse: any feature that involves a human references `people.id`. Extend with columns only for attributes true of people in general; feature-specific person data gets its own table with a FK.
Do not: store names/emails in other tables; add sensitive fields here (use `people_sensitive`).
Columns:
- id: Primary key.
- email: Case-insensitive email address; the main lookup and dedupe key across CRM, portal auth, and imports.
- full_name: Full name as captured at source; inconsistent ordering (Vietnamese Family-Middle-Given vs Western Given-Family), so UI code prefers `display_name` via `personName()`.
- first_name: Given-name part, when captured separately from `full_name`.
- last_name: Family-name part, when captured separately from `full_name`.
- preferred_name: The name the person actually goes by; preferred over `full_name` in greetings and lists.
- phone: Contact phone number, free text.
- avatar_url: URL of the person's profile photo served from the public avatars storage bucket (see `lib/avatars.ts`).
- lark_dm_opt_out: True when the person asked not to receive Lark DMs from the platform; email still goes out. Read by `kernel/messaging` `sendLarkDm`, so every DM honours it.
- country: Country of residence, free text; backfilled by CRM heuristics scripts.
- timezone: The person's timezone, captured on profile edits and Stripe checkout.
- daily_focus_hours: Hours of hands-on delivery a normal day can carry for this person; the hours rule scales a day's repos down to this total when measured time exceeds it. Default 6.
- is_team_member: Flag marking the person as Edge8 staff, used to scope team lookups and exclude staff from marketing sends.
- do_not_contact: Blunt CRM-wide "never contact this person at all" flag; both this and `marketing_consent` must pass before a marketing email sends.
- owner_id: FK to people; the team member who owns this contact relationship in the CRM.
- source: Free-text provenance label for how the row was created (e.g. `edge8.ai/careers`, `intake`, import script names).
- auth_user_id: Login identity, FK to auth.users; nullable because most people in this table never log in.
- notes: Free-text CRM notes about the person.
- created_at: Row creation time.
- updated_at: Last modification time.
- gender: Self-reported gender, shown on the team profile.
- persona: Which kind of relationship this person is to Edge8. Valid values: [vendor, prospect, client, job_seeker, employee, student].
- linkedin_url: Link to the person's LinkedIn profile.
- city: City of residence, free text.
- state_province: State or province of residence, free text.
- metadata: JSONB escape hatch for experimental attributes; promote to real columns once stable.
- archived_at: Soft-delete timestamp; null means the row is active.
- archived_by: Free-text label (email) of who archived the row.
- emergency_contact_name: Name of the staff member's emergency contact, collected during onboarding.
- emergency_contact_phone: Phone number of the staff member's emergency contact.
- lark_email: Company Lark Mail address, recorded post-hire during onboarding.
- graduated_from: Non-sensitive education field (school or program), shown on the team profile.
- display_name: Canonical Given + Family rendering of the name the person goes by; the one name column safe to sort and abbreviate (see `lib/people-name.ts`).
- marketing_consent: Newsletter consent state, separate axis from `do_not_contact`; `never_asked` is the honest default for imported addresses. Valid values: [subscribed, unsubscribed, never_asked].
- marketing_consent_at: When the consent state last changed (subscribe/unsubscribe or backfill).
- marketing_consent_source: Free-text label for where the consent state came from (e.g. unsubscribe link, backfill tag).
- github_login: GitHub username (citext, unique when set); used by the human-token tracker to resolve PR authors to people.
Evidence: rows 911 · reads 281,793 · inserts 1,048 (stamped 28 Aug 2026)

### company_os.companies
One row is: one external organization in any relationship with us — prospect, client, learner org (post-bridge), partner.
Bucket: master · Customers & partners
Tier: 1 spine
Status: active
Origin: CRM flows and inquiry capture; enriched by hand. The AIO bridge will upsert learner organizations. QuickBooks customers map here via invoice sync.
Usage: 29 tables reference it; 60,101 reads. Deals, invoices, HTT client mapping, interactions all key to it.
Reuse: any org-scoped feature references `companies.id`. `lifecycle_stage` distinguishes prospect / learner / client — extend its values rather than adding boolean flags.
Do not: create per-feature "clients" or "accounts" tables; duplicate org names as text.
Columns:
- id: Primary key.
- name: Company display name; also the upsert/match key when HTT registration scripts create tracker clients.
- industry: Raw free-text industry as entered; kept untouched, with `industry_normalized` holding the taxonomy used by charts and filters.
- size_band: Employee-count band, check-constrained. Valid values: [0-50, 51-250, 251-5000, 5000+].
- country: Country the company operates from; free text, backfilled 2026-07-10.
- owner_id: The person accountable for the relationship, FK to people.
- notes: Internal free-text CRM notes; meeting-note fold-in scripts append here.
- created_at: Row creation time.
- updated_at: Last modification time.
- priority: Manual account priority used to badge and filter the clients list. Valid values: [high, medium, low].
- billing_address: Billing address free text; one of the client-editable fields in the portal profile page.
- metadata: Free-form JSON side-car; known keys include `qbo_customer_ids` and `qbo_customer_ids_aio` (realm-aware QuickBooks customer mapping per legal entity) plus payment details merged by the Stripe webhook.
- archived_at: Soft-archive timestamp; null means the row is active and every query filters on it.
- archived_by: Email of the admin who archived the row; cleared on unarchive.
- lifecycle_stage: The org's account-level sales-funnel stage with Edge8, raise-only via code (never auto-demoted); whether it is a client now comes from `client_start_date`/`client_end_date`, not from this. Valid values: [none, subscriber, lead, mql, sql, opportunity, customer, evangelist].
- industry_normalized: Fixed-taxonomy industry used by charts and filters, check-constrained. Valid values: [Technology & Software, Food & Beverage, Hospitality & Travel, Financial Services, Professional Services, Real Estate & Construction, Retail & Consumer Goods, Manufacturing, Healthcare & Wellness, Legal, Marketing & Media, Education, Logistics & Supply Chain, Energy, Other].
- website_url: Canonical bare host (citext) consolidated from the old domain+website pair; the CRM match/search key for companies.
- client_types: Text array of relationship kinds an org can hold simultaneously; Edge8-internal, never exposed to the portal.
- is_ai_program: Whether this org is in an AI program engagement (true means tracker on, at least one repo); set by the HTT registration pipeline.
- client_start_date: The day the client relationship began. Set on the admin company page, or filled by the QuickBooks invoice sync from the first invoice when empty. With client_end_date, decides current and former clients (kernel/identity/client-status.ts).
- client_end_date: The day the client relationship ends; null means open-ended. Once it has passed the company is a former client: off the Clients list, but its hub and portal stay on.
- app_url: Full URL of the client's own application (its 8 Edges instance or another app Edge8 runs for it), shown in the client portal as "Open <company>"; null when it has none. Set on the admin company page, never by the client.
- time_zone: The client's time zone, an IANA name such as America/New_York, set by hand on the company page; null until set. Client-facing timing (a scheduled member email, a staffed member's working day) reads it.
- working_day_start: The local time the client's working day starts, such as 09:00, in time_zone; null until set. A start needs a time zone.
Evidence: rows 256 · reads 60,101 · inserts 256 (stamped 28 Aug 2026)

### company_os.team_members
One row is: one employment relationship — a person in a seat at one of our legal entities; a person can appear more than once across time.
Bucket: master · People & org structure
Tier: 1 spine
Status: active
Origin: HR onboarding flow on hire; updated on role or entity changes.
Usage: 32 tables reference it; 36,447 reads. Compensation, staff assignments, leave, coaching, and equipment hang off it.
Reuse: employment-scoped facts (comp, leave, assignments) FK here; person-scoped facts (qualifications, identity) FK to `people`.
Do not: conflate with `people` — a team member is always also a person via `person_id`.
Columns:
- id: Primary key.
- person_id: The human behind this employment, FK to people.
- department_id: FK to departments; the org unit this employment belongs to.
- position_id: FK to positions; the job position held.
- manager_id: FK to team_members; the direct manager, used for probation reviews, coaching, and leave approval.
- employee_number: Internal HR employee code, shown on the team profile.
- employment_type: Contractual engagement type; `contract` rows form the contractor roster. Valid values: [full_time, part_time, contract, intern, temp, advisor].
- work_location: Where the person works, free text.
- work_schedule: Name of the work schedule the person follows (for instance Vietnam schedule), free text; backfilled 13 Sep 2026.
- status: Lifecycle state of the employment; most queries filter to `active`. Valid values: [candidate, pre_start, active, on_leave, notice, terminated, alumni].
- start_date: First day of employment; anchor for onboarding cycles and tenure.
- end_date: Last day of employment, set when the person leaves.
- termination_reason: Why the employment ended. Valid values: [voluntary, involuntary, end_of_contract, redundancy, retirement, other].
- termination_note: Free-text comment on why the employment ended, beside the termination_reason code; null when nobody has written one. Same audience as termination_reason: the service role, chatbot_reader, chatbot_writer (read and write) and the other table-level readers; never team_chatbot_reader. Added 19 Dec 2026.
- created_at: Row creation time.
- updated_at: Last modification time.
- leave_policy_id: FK to leave_policies; which time-off accrual policy applies, assigned by HR.
- employment_stage: Onboarding and off-ramp stage; null means confirmed/regular. Valid values: [pre_boarding, probation, full_time, declined_offer, rescinded, failed_probation].
- probation_ends_on: Date probation ends (defaults to Day 60 from start); drives the probation review window and can be extended.
- contract_start_date: Official contract start date, set to the day after probation ends; the anchor for performance-review scheduling (falls back to `start_date`).
- career_track: Whether the person grows as an individual contributor or a manager. Valid values: [ic, manager].
- career_level: Level on the career ladder, used by performance reviews. Valid values: [junior, collaborator, senior, principal].
- permissions: Admin-granted access beyond what the person's own data implies; `revenue` opens the Revenue section, `payroll` opens Payroll and is granted only by a super admin. Set from the admin Team roster, never by the employee. Valid values: [revenue, payroll].
Evidence: rows 64 · reads 36,447 · inserts 72 (stamped 28 Aug 2026)

### company_os.deals
One row is: one revenue opportunity with one company, moving through one pipeline's stages.
Bucket: transactional · Revenue documents
Tier: 1 spine
Status: active
Origin: sales flows; created from converted leads and inquiries; heavily hand-worked (over 1,000 updates on 138 live rows — the actively managed pipeline).
Usage: pipeline views, forecasting, handoff into delivery, affiliate and referrer attribution.
Reuse: anything that means "potential money from a company" is a deal or a column on deals. New sales motions get a new `pipelines` row, not a new table.
Do not: create parallel opportunity or quote tables; a future CPQ feature should FK to deals.
Columns:
- id: Primary key.
- pipeline_id: FK to pipelines; the pipeline this deal moves through (code selects the oldest active pipeline as the default).
- stage_id: Current pipeline stage, FK to pipeline_stages.
- stage_moved_by: Who is moving the deal to a new stage, set in the same statement as stage_id; a trigger copies it to deal_stage_log.moved_by and clears it. Null means the writer did not say (A.32, ADR-0011).
- stage_move_note: Why the deal is moving, set with stage_id; copied to deal_stage_log.note by a trigger and cleared (A.32, ADR-0011).
- title: Short deal label, e.g. "<person name> - SDR handoff" for handoff-created deals.
- person_id: FK to people; the primary contact on the deal.
- company_id: FK to companies; the account the revenue belongs to.
- amount_cents: Deal value in minor units with currency; amount_usd_cents/fx_rate carry the normalized figure.
- currency: ISO currency code of amount_cents, stored lowercase (e.g. usd).
- status: Deal outcome, set from the stage by a database trigger on every write, so it cannot disagree with the stage (is_won stage -> won, is_lost -> lost, else open; ADR-0011). Valid values: [open, won, lost].
- probability: Forecast percentage 0-100; entering the Contract Sent stage sets it to 90 once, later manual overrides stick.
- owner_id: FK to people; the team member who owns/closes the deal.
- affiliate_id: FK to affiliates; attributes the deal to a referral code.
- source: Free-text origin tag of the deal, e.g. `sdr_handoff` or `portal_build_team`.
- expected_close_date: Rep-entered date the deal is expected to close; used in pipeline forecasting views.
- closed_at: When the deal was closed (won or lost); set by the trigger on entering Won or Lost and cleared in an open stage.
- metadata: Free-form JSON side-car; edges metrics read a `categories` array (e.g. `[{"name":"AI Program"}]`) from it.
- created_at: Row creation time.
- updated_at: Last modification time.
- service_line_id: FK to service_lines; the business unit/offering the revenue belongs to.
- next_step: Free-text next action the rep has committed to on this deal.
- next_step_date: Date the next step is due.
- handoff_status: State of the SDR-to-closer handoff contract; deals created from the lead queue start pending until the closer decides. Valid values: [pending, accepted, rejected].
- handoff_rejected_reason: Why the closer rejected the handoff; required on reject. Valid values: [not_qualified, bad_fit, duplicate, bad_timing, other].
- handoff_note: Optional free-text note the closer attaches to the accept/reject decision.
- handoff_decided_at: When the closer accepted or rejected the handoff.
- lost_reason: Why a lost deal was lost; filled on close-lost only, and cleared by the trigger once the deal is not lost.
- archived_at: Soft-archive timestamp; null means active.
- archived_by: Email of the admin who archived the deal.
- amount_usd_cents: USD-normalized deal value in cents, derived by the deals_derive_usd trigger from amount_cents and the cached rate in fx_rates whenever the amount or currency changes; NULL when the currency has no cached rate. Never written by hand; prefer this when aggregating across currencies.
- fx_rate: Currency-to-USD rate the trigger used for amount_usd_cents (1 for USD); fx_rate_fetched_at is when that cached rate was refreshed.
- campaign_id: FK to marketing_campaigns; the campaign this deal is attributed to, set by hand on the deal form until intake carries it.
- fx_rate_fetched_at: When the FX rate was fetched.
- proposal_url: Link to the proposal document for this deal.
- contract_url: Link to the contract document for this deal.
- referrer_id: Person who referred this deal, FK to people - the referral loop is load-bearing.
- position: Manual 0-based ordering of the deal within its stage on the board/list; backfilled from created_at desc at rollout.
- referrer_company_id: Company that directly referred this deal (mirrors person referrer_id); attributes referred deals to a company affiliate, FK to companies.
Evidence: rows 138 · reads 5,898 · inserts 191 (stamped 28 Aug 2026)

### htt.pull_requests
One row is: one pull request observed in a tracked client or internal repo — the raw evidence of engineering effort.
Bucket: transactional · Effort & value measurement
Tier: 1 spine
Status: active
Origin: written only by the nightly GitHub sync (the `human-tokens` service account). Humans never write it. Not reliably re-fetchable once repo access lapses — treat as original data despite being a sync target.
Usage: the mint engine derives `token_entries` from it; project summaries and client-facing burn reporting read it. Largest table owned (5,230 rows).
Reuse: consume read-only; effort analytics build views over it.
Do not: hand-correct rows (the `pr_attribution_overrides` correction table was dropped 27 Aug 2026 — recreate an overrides mechanism rather than editing raw rows); join clients by name (use `client_identities`).
Columns:
- id: Primary key.
- repo_id: FK to htt.repos; the repository this PR belongs to.
- github_pr_id: Global numeric GitHub PR id; the sync's upsert conflict key (unique).
- number: PR number within the repo.
- title: PR title from GitHub.
- author_login: GitHub login of the PR author; the configured central service identity is substituted only when GitHub reports the author as unknown.
- author_person_id: FK to people; the real human author, resolved from the PR body's author block email first, then the GitHub login; null counts as unattributed in sync runs.
- url: GitHub web URL of the PR.
- state: GitHub PR state. Valid values: [open, merged, closed].
- status: Token-accounting verification state of the PR. Valid values: [tracked, verified, disputed, excluded].
- opened_at: When the PR was opened on GitHub.
- merged_at: When the PR was merged; null if not merged.
- closed_at: When the PR was closed; null while open.
- head_branch: PR head ref (branch name) from the GitHub API; joined against `token_entries.session_branch` on the same repo, using per-branch time windows, to attribute session tokens to this PR.
- session_id: Claude Code session UUID parsed from the PR body's Claude-Session trailer line (stamped by the client repo's committed git hook); groups PRs from one sitting; null when the PR carries no sane trailer.
- session_started_at: Session start instant parsed from the PR body's Claude-Session-Start trailer line; self-reported by the contributor machine, and the sync rejects a start at or after opened_at; capture-only today — no mint rule reads it yet.
- session_start_source: Provenance of the session columns, so trailer rows never masquerade as telemetry-grade data. Valid values: [commit-trailer].
- created_by: Audit label (text) of who or what created the row.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 5,230 · reads 7,011 · inserts 5,387 (stamped 28 Aug 2026)

### htt.model_prices
One row is: one Claude model's Anthropic list price (USD per 1M tokens) plus its prompt-cache multipliers, used to price `htt.token_entries` usage components at read time.
Bucket: other · Effort & value measurement
Tier: 3 support
Status: active
Origin: seeded by migration `20260907180000_htt_usage_components_and_model_prices.sql`; edited only through the service role (Supabase Studio or SQL) when Anthropic changes list prices. Never written by app code or contributors.
Usage: read by any future AI-cost figure that multiplies `token_entries.input_tokens` / `output_tokens` / cache columns by these rates; sibling of `public.model_prices` in human-token-tracker PR #158. Not yet read by edge8-web code.
Reuse: any Edge8-side cost-of-delivery computation reads rates from here rather than hardcoding them; pricing is applied at read time so a rate change reprices every v2 row without a backfill.
Do not: store a priced dollar figure on `token_entries`; confuse this (Edge8's cost of delivery) with a client's negotiated billing rate.
Columns:
- model: Primary key; the Claude model id as the CLI reports it (e.g. `claude-opus-5`).
- input_usd_per_million: List price of uncached input tokens, USD per 1M.
- output_usd_per_million: List price of output tokens (incl. thinking), USD per 1M.
- cache_write_5m_multiplier: Prompt-cache write with 5-minute TTL, as a multiple of the input price. Default 1.25.
- cache_write_1h_multiplier: Prompt-cache write with 1-hour TTL, as a multiple of the input price. Default 2.0.
- cache_read_multiplier: Prompt-cache read, as a multiple of the input price. Default 0.10.
- notes: Free-text provenance (e.g. seed date, price-change source).
- updated_at: Last modification time; maintained by the `htt.set_updated_at` trigger.

### htt.token_entries
One row is: one minted human-token record attributed to a person, repo, and client for a span of work.
Bucket: transactional · Effort & value measurement
Tier: 1 spine
Status: active
Origin: written by the mint engine from `pull_requests`; humans never insert directly. Span tiling is the settled minting spec; tenths are the final granularity.
Usage: the evidence behind renewal and referral conversations; wallet and burn reporting (UI vocabulary: burnt / allotted / unburnt only — never hours).
Reuse: read-only for consumers; derived value metrics are views on top, not sibling tables.
Do not: over-count under any tuning (under-count anomalies are acceptable, over-count never); introduce hours as a UI unit downstream.
Columns:
- id: Primary key.
- company_id: FK to companies; denormalized owning company for fast filtering and burn rollups.
- repo_id: FK to htt.repos; the repo the tokens were spent on; rows stay repo-scoped when no PR can be attributed.
- pull_request_id: FK to htt.pull_requests; back-filled by the attribution pass that matches `session_branch` to a PR's `head_branch` within its time window; null means repo-scoped only.
- person_id: FK to people; the real human contributor; null for owner/client effort and app rows.
- kind: What the amount measures. Valid values: [human, claude, app].
- amount: Token amount: raw model tokens for kind `claude`/`app`; centihours of active human effort (hours * 100) for kind `human`.
- source: How the entry was produced. Valid values: [pr_commit, pr_review, planning, design, research, manual, session, app].
- occurred_at: Instant the work or usage happened (session end for telemetry rows; noon UTC of the day for app rows).
- occurred_on: Calendar day for per-day keyed rows (human effort and app tokens); part of the daily dedup indexes; null for per-session claude rows.
- status: Review state of the entry. Valid values: [recorded, approved, disputed, excluded].
- session_branch: Git branch the Claude Code session was on at SessionEnd; the exact correlation key used to back-fill `pull_request_id`; null rows stay repo-scoped.
- session_id: Claude Code session id; idempotency key as (session_id, kind), with effort-log human rows suffixed `-h` so they never collide with the claude row.
- model: Dominant model by API-call count for the session (telemetry schema v2, edge8-telemetry >= 1.3.0). Null for pre-v2 rows and for `human`/`app` rows.
- input_tokens: Uncached input tokens (schema v2). Null = pre-v2 row. Priced at read time against `htt.model_prices`, never stored priced.
- output_tokens: Output tokens including thinking (schema v2). Null = pre-v2 row.
- cache_write_tokens: Total prompt-cache write tokens (schema v2). May exceed the 5m + 1h split when the CLI gave no TTL breakdown; the remainder is priced as 5m.
- cache_write_5m_tokens: Prompt-cache writes with the 5-minute TTL (schema v2); 0 when the CLI gave no split.
- cache_write_1h_tokens: Prompt-cache writes with the 1-hour TTL (schema v2); 0 when the CLI gave no split.
- cache_read_tokens: Prompt-cache read tokens (schema v2). Not part of `amount` for kind `claude`.
- created_by: Audit label (text) of who or what created the row.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 1,083 · reads 2,531 · inserts 1,762 (stamped 28 Aug 2026)

---

## Security boundaries (empty or small by design — never judge by row count)

### company_os.people_sensitive
One row is: one person's sensitive personal attributes, split from `people` so broad reads can never see them.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: HR flows gated by canViewSensitive.
Usage: super-admin people views only. RLS on, no policies, service-role only.
Reuse: any new sensitive person attribute goes here, not on `people`.
Columns:
- person_id: Primary key and FK to people; one restricted legal/payroll PII row per person, readable only via the service-role client after `canViewSensitive()`.
- date_of_birth: Date of birth, for HR/legal records.
- national_id_number: Vietnamese national ID (CCCD) number.
- national_id_issue_date: Issue date printed on the national ID.
- national_id_issue_place: Issuing authority/place printed on the national ID.
- permanent_address: Permanent (registered) address, as on legal documents.
- current_address: Current residential address.
- marital_status: Marital status, for HR records.
- bank_name: Bank the salary is paid into, collected during onboarding.
- bank_account_number: Salary bank account number.
- bank_branch: Branch of the salary bank account.
- tax_code: Personal income tax code.
- social_insurance_number: Vietnamese social insurance number.
- id_front_path: Storage path of the ID-card front image in the private `id-documents` bucket; served only via short-lived signed URLs.
- id_back_path: Storage path of the ID-card back image in the private `id-documents` bucket.
- id_selfie_path: Storage path of the ID-verification selfie in the private `id-documents` bucket, uploaded during onboarding.
- notes: Free-text notes on the sensitive record; audit log records that it changed, never its value.
- created_at: Row creation time.
- updated_at: Last modification time.
- place_of_birth: Place of birth, as on legal documents.
- native_province: Native province (que quan), a standard Vietnamese HR field.
Evidence: rows 31 · reads 677 · inserts 31 (stamped 28 Aug 2026)

### company_os.candidate_sensitive
One row is: one candidate's sensitive attributes (salary expectation, recruiter-verified and AI-extracted), split from `candidate_profile` so broad ATS reads can never see them.
Bucket: master · Candidates
Tier: 3 support
Status: active
Origin: recruiter flows gated by canViewSensitive; hardened 26 Aug 2026 and explicitly revoked from `chatbot_reader`.
Usage: super-admin candidate views only. Zero rows today is deliberate: relocated for future writes.
Reuse: any new sensitive candidate attribute goes here, mirroring the `people_sensitive` convention.
Do not: put salary or PII on `candidate_profile` or `applications`; those are read broadly, including by the interview-panelist AI prompt.
Columns:
- person_id: Primary key and FK to people; one restricted candidate-salary row per candidate, gated on `canViewSensitive()` (super admins only).
- salary_expectation_cents: Recruiter-entered structured salary expectation, in minor units of the currency; never written to the audit log.
- salary_expectation_currency: Currency of the structured salary expectation.
- ai_salary_expectation: Free-text salary expectation extracted by the AI resume screener; not editable in the recruiter form.
- notes: Free-text sensitive notes on the candidate.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 0 · reads 5 · inserts 0 (stamped 28 Aug 2026)

### company_os.compensation_sensitive
One row is: one compensation arrangement for a team member, effective-dated with approver — real pay data.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: HR comp-change flows with `approved_by` and `change_reason`; renamed from `compensation` 28 Aug 2026 to match the `_sensitive` convention.
Usage: admin comp views and contractor payment calculation, gated by canViewSensitive; blocked by name in the NL-to-SQL assistant block-lists.
Reuse: comp history extends here (`effective_from`/`effective_to`, `is_current`); never store pay on `team_members` or `people`.
Columns:
- id: Primary key.
- team_member_id: FK to team_members; whose pay arrangement this row is.
- comp_type: What kind of pay the row records; `base_salary` rows are employee salaries, `hourly`/`overtime`/`billable` are contractor rates. Valid values: [base_salary, hourly, bonus, commission, equity, stipend, allowance, overtime, billable].
- amount_cents: Generic amount in minor units of `currency`; for salary rows it mirrors `salary_usd_cents` so non-salary readers still see a value.
- currency: ISO-ish currency code of `amount_cents` (e.g. `usd`).
- pay_period: How often the amount is paid. Valid values: [annual, monthly, semi_monthly, biweekly, weekly, hourly, one_time].
- effective_from: Start date of this comp arrangement; history is kept as rows, not overwrites.
- effective_to: End date of the arrangement; a salary change closes the old row by setting this to the new row's `effective_from`.
- is_current: Whether this is the active arrangement for the team member.
- change_reason: Free-text reason for the change (raise, promotion, correction).
- approved_by: FK to team_members; approver of the change. Currently left null by app code - the approver is recorded in the audit log instead.
- notes: Free-text notes on the arrangement.
- created_at: Row creation time.
- updated_at: Last modification time.
- salary_vnd: Salary in whole VND; with `salary_usd_cents` this dual-currency pair is the record of truth for base salaries.
- salary_usd_cents: Salary in USD cents, converted from VND at a fixed 25,500 VND/USD rate (not live fx).
Evidence: rows 37 · reads 461 · inserts 37 (stamped 28 Aug 2026)

### company_os.payroll_runs_sensitive
One row is: one month's payroll for one of our legal entities, as the accountant's workbook for that month states it.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the payroll importer, from the monthly workbook (the workbook is the source of truth); history from Jan 2024. A later upload tool writes it the same way.
Usage: the Payroll admin screens, behind the `payroll` team permission; blocked by name in the NL-to-SQL assistant block-lists.
Reuse: every payroll month, for any entity, is a row here; its people are rows in `payroll_lines_sensitive`. Totals are summed from the lines, never stored.
Do not: store salary arrangements here (that is `compensation_sensitive`); read it without the payroll permission.
Columns:
- id: Primary key.
- legal_entity_id: FK to legal_entities; the employer that ran this payroll.
- period: First day of the month the payroll pays.
- status: Where the run stands; imported history is `paid`. Valid values: [draft, approved, paid].
- is_estimate: True when the workbook marks the month as an estimate rather than the final payroll.
- working_days: Standard working days in the month, from the workbook.
- source_file: File name of the workbook the run was imported from.
- imported_at: When the importer last wrote this run.
- imported_by: Email of the person who ran the import.
- notes: Free-text notes on the run.
- created_at: Row creation time.
- updated_at: Last modification time.
- archived_at: Soft-delete time; an archived run is ignored by every reader.

### company_os.payroll_lines_sensitive
One row is: one team member's pay in one payroll run, every figure of the workbook's register row in whole VND.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the payroll importer, one line per register row, matched to its team member by tax code or ID number first and name second; a run with an unmatched name is not written.
Usage: the Payroll admin screens and the Payroll tab of a team member profile, behind the `payroll` team permission; blocked by name in the NL-to-SQL assistant block-lists.
Reuse: any per-person payroll figure lives here; a one-off item the workbook adds for a month (13th salary, PIT refund, a correction) goes in `adjustments`, not a new column. Money is whole VND in `_vnd` columns, following `compensation_sensitive.salary_vnd`.
Do not: repeat tax code, national ID or bank account here (they live on `people_sensitive`); write salary history from it (that is `compensation_sensitive`).
Columns:
- id: Primary key.
- payroll_run_id: FK to payroll_runs_sensitive; the month and employer this line belongs to.
- team_member_id: FK to team_members; the employment this line paid.
- contract_kind: Valid values: [employee, service]. Which section of the register paid this line: employee for the official employee section, service for a service contract. One person can be paid under both in one month.
- position: Position as printed on the workbook that month.
- on_probation: Whether the workbook marks the person as on probation that month.
- dependents: Number of registered dependents used for the family deduction.
- contract_salary_vnd: Monthly contract salary in whole VND.
- days_worked: Days worked in the month.
- gross_salary_vnd: Salary earned for the days worked, before allowances, in whole VND.
- lunch_allowance_vnd: Lunch allowance, tax free, in whole VND.
- internet_allowance_vnd: Internet allowance in whole VND.
- phone_allowance_vnd: Telephone allowance in whole VND.
- other_allowance_vnd: Any other allowance the workbook lists, in whole VND.
- bonus_vnd: Bonus paid in the month, in whole VND.
- overtime_vnd: Overtime pay, tax free, in whole VND.
- overtime_hours: Overtime hours worked in the month.
- total_income_vnd: Total income in the month, in whole VND.
- insurance_base_vnd: Salary the insurance contributions are computed on, in whole VND.
- employee_si_vnd: Employee social insurance contribution in whole VND.
- employee_hi_vnd: Employee health insurance contribution in whole VND.
- employee_ui_vnd: Employee unemployment insurance contribution in whole VND.
- self_deduction_vnd: Personal income tax self deduction in whole VND.
- family_deduction_vnd: Personal income tax family deduction for dependents in whole VND.
- taxable_income_vnd: Income subject to personal income tax, in whole VND.
- pit_vnd: Personal income tax withheld, in whole VND.
- net_salary_vnd: Net salary after insurance and tax, in whole VND.
- employer_si_vnd: Employer social insurance contribution in whole VND.
- employer_hi_vnd: Employer health insurance contribution in whole VND.
- employer_ui_vnd: Employer unemployment insurance contribution in whole VND.
- other_receivable_vnd: Other amounts the company recovers from the person this month, in whole VND.
- other_payable_vnd: Other amounts the company owes the person this month, in whole VND.
- paid_vnd: Amount actually paid to the person's bank account, in whole VND.
- unpaid_leave_days: Days of unpaid leave taken in the month, from the timesheet.
- annual_leave_days: Days of annual leave taken in the month, from the timesheet.
- adjustments: One-off labelled amounts the workbook adds for this month, as a list of label and amount_vnd pairs.
- source_row: Row number of the register line in the source workbook.
- created_at: Row creation time.
- updated_at: Last modification time.

### company_os.team_member_contracts_sensitive
One row is: one signed employment or service contract of one team member, as a PDF an admin uploaded, with the dates it runs from and to.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: the Contracts card on the team member profile (org entity, T1.107, 2026-12-18), the only writer: an admin uploads the signed PDF, the server reads the start and end dates from it, and the admin checks or corrects them before the row is saved.
Usage: the Contracts card on /admin/talent/team/[id], gated by people.pay because a contract states pay, and Your contracts on /team/profile, where a person sees their own and no other (T1.110); the PDF opens through a one-minute signed URL issued after that check.
Reuse: any signed contract between Edge8 and a team member that was signed outside the app (on paper, or by another service). A contract both parties sign in the app is an agreements row instead.
Do not: store a status column (Active, Replaced, Ended and Starts later are worked out from the dates on read); copy the contract's pay into a column (compensation_sensitive holds pay); delete a row or its file (archive it); serve the file to anyone but a holder of people.pay or the person the contract is with.
Columns:
- id: Primary key.
- team_member_id: FK to team_members; whose contract this is. Restricted on delete, so a contract never vanishes with its employment row.
- starts_on: The day the contract starts, as the admin saved it.
- ends_on: The day the contract ends, as the admin saved it; null for an open-ended contract.
- filename: The PDF's name as it was uploaded, shown in the card.
- storage_path: The object's path in the private employment-contracts bucket; unique.
- sha256: The SHA-256 of the stored PDF in lowercase hex, so the file the dates were read from can be checked later.
- size_bytes: The stored PDF's size in bytes.
- dates_read: What the model read from the PDF before the admin saved, as {starts_on, ends_on, read} (read false when no date could be read); kept to see how often the read is corrected.
- uploaded_by: FK to people; the admin who uploaded and saved the contract.
- created_at: When the contract was saved.
- updated_at: When the row last changed.
- archived_at: When an admin removed the contract from the card; null while it shows.
- archived_by: FK to people; the admin who removed it.

---

## Tier 2 — stage engines

### Attract

### company_os.events
One row is: one event we run or speak at — workshop, retreat, talk night — with capacity, dates, and status.
Bucket: master · Products & offerings
Tier: 2 stage engine
Status: active
Origin: events admin flows.
Usage: 5 tables reference it (registrations, agenda, P&L, talks, products); 4,054 reads — the events surface and public pages.
Reuse: new event-scoped features FK to `events.id`; ticketing links via `products.event_id`.
Columns:
- id: Primary key.
- slug: Unique URL slug identifying the event; also the join key for the products backfill from `cohort_slug`.
- type: Kind of event. Valid values: [retreat, workshop, webinar, micro_session, dinner, private_trip, company_event].
- status: Event lifecycle state; `register_for_event` only accepts registrations while `open`. Valid values: [draft, published, open, closed, completed, cancelled].
- visibility: Who can see the event. Valid values: [public, private, internal].
- title: Display title of the event.
- blurb: Short teaser text for listings.
- description: Long-form event description.
- location: Free-text venue/city of the event.
- starts_at: Event start instant.
- ends_at: Event end instant.
- timezone: IANA timezone the event runs in; defaults to `Asia/Ho_Chi_Minh`.
- capacity: Total seat cap; `register_for_event` counts held seats as sum(1 + guest_count) and waitlists past this; null means uncapped.
- cover_image_url: URL of the event's cover image (event-media storage bucket).
- owner_person_id: FK to people; the internal owner responsible for the event.
- landing_path: Site-relative path of the event's landing page; the portal links here instead of the default `/events/[slug]` page when set.
- feedback_survey_id: FK to surveys; the post-event feedback survey, validated to exist before linking and used to send feedback requests.
- notes: Internal admin notes on the event.
- metadata: Free-form JSON (e.g. backfill markers); defaults to `{}`.
- archived_at: When the event was archived out of admin lists; null while live.
- created_at: Row creation time.
- updated_at: Last modification time.
- media: Ordered gallery JSON array of `{kind: image|video, url, caption}`; images live in the event-media bucket, videos are external URLs embedded by the public page.
- attendee_count_override: Manual headcount for events measured without a registration list (keynotes, workshops); admin shows coalesce(this, active registrations + guests).
- registered_count_override: Manual override for the admin "registered" count for headcount-measured events; null derives it from event_registrations.
Evidence: rows 22 · reads 4,054 · inserts 22 (stamped 28 Aug 2026)

### company_os.event_registrations
One row is: one person's registration for one event, from signup through attendance.
Bucket: transactional · Revenue documents
Tier: 2 stage engine
Status: active
Origin: public registration flows and admin entry.
Usage: 10,349 reads — event pages, capacity checks, follow-up.
Reuse: attendance-scoped facts extend here; the registrant is a `people` row.
Columns:
- id: Primary key.
- order_id: FK to orders; the payment order behind a paid registration (set by the Stripe webhook flow); null for free/manual registrations.
- product_id: FK to products; the ticket tier purchased, whose own `capacity` is enforced per tier at registration.
- person_id: FK to people; the CRM person who registered.
- attendee_name: Name of the attendee as entered at registration (may differ from the person record).
- attendee_email: Attendee email (citext); part of the registration idempotency check per event and person.
- status: Registration lifecycle state; legacy `confirmed` is read as `registered` and never rewritten, and `pending_payment`/`registered`/`attended`/`confirmed` hold seats. Valid values: [confirmed, refunded, pending_payment, registered, waitlisted, cancelled, attended, no_show].
- created_at: Row creation time.
- event_id: FK to events; the event this registration belongs to.
- guest_count: Extra guests on this registration; each row holds 1 + guest_count seats against event and tier capacity.
- waitlist_position: Position in the waitlist queue when the event was full at registration; null otherwise.
- ticket_code: Unique 12-char Crockford base32 ticket code (crypto-random, no I/L/O/U), generated by `new_ticket_code()` and looked up by the `/t/[code]` ticket page.
- checked_in_at: When the attendee was checked in at the door; set together with status `attended`, cleared when check-in is undone.
- confirmation_sent_at: When the registration confirmation was sent; defined by the lifecycle migration but has no writer in the current codebase.
- cancelled_at: When the registration was cancelled; null while active.
- notes: Internal admin notes on the registration.
Evidence: rows 14 · reads 10,349 · inserts 18 (stamped 28 Aug 2026)

### company_os.marketing_content
One row is: one planned or published piece of marketing content (blog, email, social, broadcast) with channel, status, and authored body.
Bucket: transactional · Marketing & content execution
Tier: 2 stage engine
Status: active
Origin: marketing planning flows and content production; renamed from `marketing_calendar` 28 Aug 2026, `body_html` added for authored email/content HTML.
Usage: the marketing workspace (15,218 reads); images live in `marketing_asset_images` keyed by `entry_id`.
Reuse: any new content type is a channel/status value here, not a new table — this is the one content table after the unused content_* system was dropped.
Do not: recreate a separate calendar or content system; the 27 Aug cleanup removed six unused content tables.
Columns:
- id: Primary key.
- title: Title of the content piece.
- brand_id: FK to brands; which identity (Edge8, AI Officer) the content publishes as.
- pillar: Legacy free-text pillar label, superseded by `pillar_id` and left in place unwritten.
- channel: Publishing channel for the piece. Valid values: [blog, email, linkedin, facebook, twitter].
- status: Workflow state on the content kanban. Valid values: [idea, drafted, approved, scheduled, published, skipped].
- publish_date: Planned publish date on the calendar.
- parent_id: FK to marketing_content; the repurposing waterfall — a channel derivative points at its core asset (usually the blog post).
- copy_md: The drafted content body in markdown.
- asset_url: Source asset URL for the piece; distinct from `posted_url` (where it went live).
- notes: Free-form working notes on the entry.
- sort_order: Kanban rank within a status column; double precision so a drag between two cards is a midpoint write, not a column renumber.
- created_by: Who created the entry.
- created_at: Row creation time.
- updated_at: Last modification time.
- pillar_id: FK to marketing_pillars; the brand's controlled content pillar for reporting.
- posted_url: The live URL after publishing — recorded manually for social posts, stamped with the blog URL by the publish flow once that URL answers 200. A published blog without one is not live yet.
- blog_style: Blog style slug chosen from the brand's style catalogue (e.g. `thesis`, `case-study`).
- image_type: How the visual is sourced. Valid values: [real, ai, mixed, none].
- seo_md: The loose SEO deliverable in markdown (title tag, meta, slug, keywords); parsed once at blog publish into the normalized columns below, never re-parsed at render.
- image_brief_md: The design brief for the visual (concept and palette).
- image_style: Aesthetic style slug for the image (e.g. `pop-art`); distinct from `image_type`, which is the source.
- social_style: Social post style slug (e.g. `hook-story`, `hot-take`).
- image_url: URL of the rendered hero/social image in the public `marketing` storage bucket; mirror of the selected `marketing_asset_images` row.
- broadcast_id: FK to email_campaigns; the actual email send linked to this entry, so the calendar shows true send status.
- campaign_id: FK to marketing_campaigns; the umbrella campaign this asset belongs to (nullable — assets can exist without one).
- slug: Public blog URL slug; unique among published blog entries via a partial index.
- title_tag: SEO title tag, normalized from `seo_md` at publish time.
- meta_description: SEO meta description for the public blog page.
- excerpt: Short summary shown on blog listing cards.
- primary_keyword: Primary SEO keyword for the post.
- category: Blog category display name (e.g. `Innovation`).
- category_slug: Blog category slug (e.g. `innovation`).
- read_time: Precomputed `N min read` label, set at publish.
- published_at: When the blog post went live.
- body_html: The authored email/content HTML, which references image-library images by URL; added alongside the marketing_calendar to marketing_content rename.
- live_check_error: Why the blog post's last publish is not live on its site, as the calendar shows it (`answered 404 at 15:32`); null once the live URL answers 200 or for a post never published. Written by the publish flow and the blog-live-check routine.
- pre_publish: The post's `status`, `publish_date` and `published_at` from before a publish whose live URL has not yet answered 200, kept so the blog-live-check routine can put them back if it never does; null otherwise.
Evidence: rows 107 · reads 15,218 · inserts 120 (stamped 28 Aug 2026)

### company_os.affiliates
One row is: one affiliate partner who can be attributed on deals, orders, and subscriptions.
Bucket: master · Customers & partners
Tier: 2 stage engine
Status: active
Origin: partnerships flows.
Usage: 7 tables reference it; commission and payout records key to it.
Reuse: partner-attribution features FK here; the person behind an affiliate is a `people` row.
Columns:
- id: Primary key.
- code: Unique referral code (citext, e.g. SPRINGSALE) the customer uses at checkout; policy since 2026-07-17 is one active code per person.
- person_id: FK to people; the individual affiliate, or for a company affiliate the acting/portal contact who picks the redemption choice.
- rate: Legacy default commission rate kept for the NOT NULL column (0.20 on insert); the realized rate is a per-commission redemption choice (0.20 work credit / 0.10 cash) on affiliate_commissions.
- program_type: How the code compensates: commission accrues referral revenue, discount gives the buyer a price cut and earns nothing. Values seen in code: [commission, discount].
- stripe_coupon_id: Stripe coupon backing the code's checkout discount, when one exists.
- active: Whether the code is live; consolidation deactivates (never deletes) codes so history and commissions are preserved.
- notes: Free-text admin notes; deactivations and referral context are appended here as an audit trail.
- created_at: Row creation time.
- updated_at: Last modification time.
- company_id: The affiliate company when this is a company affiliate (the primary case); at least one of company_id/person_id is set, FK to companies.
- code_discount: TODO(owner): purpose unclear from code.
- code_commission: TODO(owner): purpose unclear from code.
- referred_by: TODO(owner): purpose unclear from code.
- takes_work_credit: The partner's standing choice: true takes every invoice commission as 20% work credit, added to the company's Human Tokens as the invoice is paid; needs company_id. False (the default) leaves each commission for them to choose.
Evidence: rows 11 · reads 940 · inserts 12 (stamped 28 Aug 2026)

### company_os.coach_profiles
One row is: one coaching practice we are building a referral partnership with: what we know about the practice and where it stands in the coach pipeline.
Bucket: master · Customers & partners
Tier: 3 support
Status: active
Origin: the Coaches page on Revenue, written by a team member holding crm.pipeline. The practice and its coaches are found or created in the spine first (companies, people, person_companies). A list of coaches to approach is loaded as rows at stage lead.
Usage: the Coaches page and its pipeline board; the coach channel's scoreboard (conversations, practices with a system built, practices referring).
Reuse: read it for which companies are coaching practices and what we know about each. A company is a coaching practice when it has a row here; there is no company type. Count a practice's referrals from deals.referrer_company_id, never from a column here. Move the same row through the stages, never add a second one.
Do not: make a deal for a coach (a coach is a partner, not a buyer, and leads are not deals); add a second pipeline in pipelines for coaches; store a name, website or email here instead of the companies and people rows; store referral counts or revenue here; hard-delete a row (archive it).
Columns:
- id: Synthetic primary key.
- company_id: The coaching practice (companies.id); a solo coach is a practice of one. One profile per company.
- primary_person_id: The lead coach we talk to (people.id); the other coaches are people linked to the company through person_companies.
- stage: Where the practice stands in the coach pipeline: lead (on the list, no conversation yet), qualify (a real conversation has happened), proposal (the partner offer is with them), agreement (how we work together is agreed), first_sale (their first referred deal is won; the win for this pipeline), lost (not going ahead). Valid values: [lead, qualify, proposal, agreement, first_sale, lost]
- stage_changed_at: When the stage last changed, set by the writer.
- lost_reason: Why it was lost, in a sentence; null unless stage is lost.
- source: How we came to them. Valid values: [coach_intro, client_intro, referral, network, event, inbound, research, other]
- framework: The method they coach with, as its owner names it (EOS, Scaling Up, Metronomics, Pinnacle, System and Soul, their own).
- network: The coach network or certifying body they belong to, when there is one.
- area_served: Where their clients are: cities, states or countries, in words.
- coach_count: How many coaches work in the practice; 1 is a solo coach.
- active_clients: How many client companies they coach today, as they told us.
- client_profile: The clients they serve: size and industries, in words.
- engagement_model: How they sell and run coaching (subscription, meeting rhythm, days sold), in words.
- tools: The software they run clients on and anything they have built themselves.
- ai_stance: What they do about AI with clients today, in words.
- audience: Their reach beyond clients: newsletter, podcast, books, talks.
- terms: What the practice gets for a referral: commission (a share of the work), reciprocal (referrals back, no money), both. Null until agreed. Valid values: [commission, reciprocal, both]
- system_built: True once we have built or installed a system for the practice itself. Optional and independent of the stage.
- ai_officer_certified: True once the lead coach holds the AI Officer certificate.
- next_step: The next action with this practice, in a sentence.
- next_step_date: The day the next step is due.
- owner_id: The team member who owns the relationship (people.id).
- notes: Free text from whoever keeps the record.
- created_at: Insert timestamp.
- updated_at: Last change, set by the writer.
- archived_at: When it was taken off the list (a duplicate or a mistake); null while live. Archived rather than deleted.
- archived_by: The person who archived it.

### Convert

### company_os.lead
One row is: one inbound or sourced lead before qualification — the rawest stage of the funnel.
Bucket: transactional · Pipeline activity
Tier: 2 stage engine
Status: active
Origin: website capture and CRM intake (the crm-lead skill writes here).
Usage: CRM triage views (3,084 reads); converts into deals.
Reuse: lead-stage attributes extend here; once qualified, the record's meaning moves to `deals`.
Do not: revive `touchpoints` (dropped) — activity logging belongs on `interactions`.
Columns:
- id: Primary key.
- person_id: FK to people, unique - one lead-satellite row per person actively being worked as a lead.
- status: Where the person sits in the SDR working queue; active statuses are new/attempting/connected/meeting_booked. Valid values: [new, attempting, connected, meeting_booked, open_deal, unqualified, nurture].
- sla_due_at: Speed-to-lead deadline; set to now + 4 hours (default) when the person is promoted to the queue, and drives queue ordering.
- attempt_count: Number of contact attempts the SDR has logged against this lead.
- disqualified_reason: Why the lead was unqualified; cleared when the person is re-promoted.
- owner_id: FK to people; the SDR who owns working this lead.
- source: Free-text acquisition channel of the lead row; carried from the promotion context.
- created_at: Row creation time.
- updated_at: Last modification time.
- pinned_at: Manual boost above the SLA-ordered queue; null = not pinned, pinned leads sort by pinned_at desc ahead of SLA/age.
Evidence: rows 46 · reads 3,084 · inserts 80 (stamped 28 Aug 2026)

### company_os.inquiries
One row is: one inbound inquiry from a public form or channel, with routing status.
Bucket: transactional · Pipeline activity
Tier: 2 stage engine
Status: active
Origin: public website forms.
Usage: CRM intake triage (5,025 reads).
Reuse: new public capture forms write here (or to `lead`), not to new tables. TODO(owner): the lead/inquiry split predates the current CRM — confirm which is canonical intake.
Columns:
- id: Primary key.
- person_id: FK to people; who sent the inbound message (created/upserted by email on intake).
- type: What kind of inbound this is; `consultation` (and other sales types) show on the sales board while non-sales types are filtered off it. Values seen in code: [consultation, retreat, general, trip, checkout, newsletter].
- subject: Short subject line, e.g. "AI Audit Request" from the contact form or the portal work-request subject.
- message: The inbound message body as submitted.
- source: Origin channel of the inquiry, e.g. `edge8.ai` or `portal`.
- source_site: Website domain the inquiry was submitted from, e.g. edge8.ai or infiniteleverage-8.com.
- status: Four working funnel stages plus terminal exits; the Stripe webhook advances retreat inquiries to won on payment. Valid values: [new_lead, contacted, qualified, no_action, spam, won, archived].
- deal_id: FK to deals; links the inquiry to the deal it produced.
- affiliate_id: FK to affiliates; attribution of the inquiry to a referral code (no active writer in current code).
- metadata: Free-form JSON side-car; the contact form stores company/team_size/name/email here, and the Stripe webhook merges payment details on won.
- created_at: Row creation time.
- campaign_id: FK to marketing_campaigns; the campaign the inquiry arrived through, when the intake form carries one.
Evidence: rows 171 · reads 5,025 · inserts 317 (stamped 28 Aug 2026)

### company_os.inquiry_triage
One row is: one inquiry's run through the inquiry-to-lead chain — where the run is, what the qualifier model read in the visitor's message, where the chain filed it, and whether a person corrected the read.
Bucket: transactional · Pipeline activity
Tier: 2 stage engine
Status: active
Origin: Z.11 (Automation Plan R1, 2026-10-09). Opened by the contact route (entities/crm/api/contact) when an inquiry is written and the chain is not off; advanced by the crm lead-driver tick driver (ADR 0015: the run's step lives in the owner's table); corrected and restarted by the qualifier actions on the Leads queue and the Inquiries board. Written only by entities/crm.
Usage: the qualifier's read on the Leads card (fit chip, reasons, suggested GPCT); the Inquiries board's chips, held-as-spam strip and run panel; the lead driver's due list; the Z.15.9 watchdog check.
Reuse: the one record of what the qualifier model said about an inquiry. A suggestion here is never a fact: the person's own GPCT answers live in person_qualifications, and the inquiry's routing status stays on inquiries.status.
Do not: copy gpct_suggested into person_qualifications without a person pressing Use these and Save; store the visitor's name, email address, phone or message text here (the message stays on inquiries); read verdict as a disqualification (the chain never disqualifies a lead).
Columns:
- inquiry_id: The inquiry this run is for; primary key, so one run per inquiry, and the row goes when the inquiry does.
- mode: How the run was opened, fixed at intake from the chain's switch. live: the contact route left promotion and the Operations line to the chain. shadow: the route took the path it takes with the chain off, and the chain only records what it would have done. Valid values: [live, shadow]
- step: Where the run is (ADR 0015). qualify, file and notify are advanced by the lead driver; done is finished; stopped carries its error until a person presses Read again. Valid values: [qualify, file, notify, done, stopped]
- started_at: The run's epoch, part of every step's tick key and of the fence on every step's write; reset by Read again, so a restarted run gets fresh ticks and an old step cannot write over it.
- error: Why the last step failed or the run stopped; required when step is stopped, cleared by Read again.
- verdict: The qualifier's read of the inquiry. sales: someone who may buy; not_sales: a job seeker, vendor, support request or partnership pitch; spam: held off the queue; needs_a_person: not read (the model failed three times, its output was unusable, or the message carried an instruction aimed at the model), so the inquiry took the path it takes with the chain off. Null until the qualify step passes. Valid values: [sales, not_sales, spam, needs_a_person]
- not_sales_kind: For a not_sales verdict, which kind, for the board's chip; null otherwise. Valid values: [job_seeker, vendor, support, partnership, other]
- fit: The qualifier's fit from 0 to 5 against the fit the contact page states; shown on the Leads card, never used to order the queue.
- reasons: Up to three short reasons for the verdict and fit, each at most 140 characters, with links, email addresses and phone numbers stripped.
- gpct_suggested: The qualifier's suggested answers to the six qualification questions (goal, plan, challenge, timeline, budget, authority), drawn only from what the visitor wrote, "Not stated" otherwise; a suggestion until a person presses Use these and Save.
- injection_suspected: True when the visitor's message carried a deterministic marker of an instruction aimed at a model; the verdict is then forced to needs_a_person.
- company_match: The live company the qualify step matched by email domain or unique exact name, before anything was linked; null when none matched.
- company_id: The company the file step linked the person to (found or created); null when nothing was linked.
- company_created: True when the file step created company_id for this inquiry (find_or_create_company_by_host); null when nothing was linked.
- possible_duplicate_ids: Other people who may be the same person (same name at the same company domain), for the Leads card's links; never merged automatically.
- customer_deal_id: The open or won deal that made the sender a current client; the line names its owner instead of queueing a lead.
- routed: Where the file step put the inquiry. queued: promoted to the SDR queue; held_spam: status spam, off the queue; kept_on_board: left on the Inquiries board, labelled; customer_owner: a current client, named to the deal owner; fallback: the chain-off path (needs_a_person). Valid values: [queued, held_spam, kept_on_board, customer_owner, fallback]
- would_route: For a shadow run only, where a live run would have filed the inquiry; compared with what a person did. Valid values: [queued, held_spam, kept_on_board, customer_owner, fallback]
- prompt_version: The lead-qualify prompt version the verdict came from.
- notice: The one-line Operations message the notify step posted, or in shadow would have posted; a template with no message body; null for a spam hold, which posts nothing.
- qualified_at: When the qualify step wrote the verdict.
- filed_at: When the file step finished.
- notified_at: When the notify step finished (posted, recorded in shadow, or nothing to post).
- review: A person's answer to the qualifier's read. accepted: it was right; corrected: corrected_verdict and corrected_fit say what it should have been. Null until someone answers. Valid values: [accepted, corrected]
- corrected_verdict: The verdict a person says was right; set only with review corrected. Valid values: [sales, not_sales, spam, needs_a_person]
- corrected_fit: The fit from 0 to 5 a person says was right; set only with review corrected.
- reviewed_by: The person who answered review.
- reviewed_at: When review was answered.
- created_at: When the contact route opened the run.
- updated_at: When the row last changed, stamped by the set_inquiry_triage_updated_at trigger (company_os.handle_updated_at), as on companies.

### company_os.interactions
One row is: one logged touch with a person or company — call, email, note, meeting reference — or one Lark or WhatsApp message, including a post to a group chat.
Bucket: transactional · Pipeline activity
Tier: 2 stage engine
Status: active
Origin: CRM flows and the crm-lead skill; every accepted email (kernel/messaging/email.ts) and every delivered Lark message (kernel/messaging/lark-log.ts).
Usage: relationship timelines on people, companies, and deals (430+ rows, growing steadily).
Reuse: THE activity log. Any "log a touch" feature writes here with `kind`; never create per-channel activity tables.
Columns:
- id: Primary key.
- kind: How the touchpoint travelled, or what it was: email, lark and whatsapp are messages; note, call, meeting, system and status_change are CRM entries (status_change rows are hidden from note threads); collections is a chase recorded against a client company from the billing page. message is a legacy kind, kept allowed. interactions_kind_check limits the values.
- subject: Short title of the touchpoint, e.g. the email subject or "Unsubscribed from marketing email".
- body: Full touchpoint content - note text, call summary, or the sent email HTML.
- occurred_at: When the touchpoint actually happened (drives timeline ordering, distinct from row creation).
- owner_id: FK to people; the team member who owns/logged the touchpoint (not populated by current code paths).
- person_id: FK to people; puts the entry on that contact's 360 timeline.
- company_id: FK to companies; copied from the deal so notes also land on the company timeline.
- subject_type: Polymorphic scope of the entry paired with subject_id; `deal` for deal communications, `application` for ATS notes. Values seen in code: [deal, application].
- subject_id: UUID of the scoped record named by subject_type (deal id or application id).
- metadata: Free-form JSON side-car recording provenance, e.g. {source: "deal_drawer"}, author_email/author_name, email to-address and format. A lark or whatsapp post to a group chat names the chat in metadata.chat, which is what lets it stand without a person, company or subject.
- category: What the touchpoint was about: workboard, one_on_one, goals, reviews, onboarding, people_ops, client, marketing, account or other. Set on emails and Lark messages by kernel/messaging (message-category.ts); null on CRM notes, calls and meetings. interactions_category_check limits the values.
- created_at: Row creation time.
Evidence: rows 439 · reads 1,570 · inserts 443 (stamped 28 Aug 2026)

### company_os.pipelines
One row is: one sales pipeline definition (one exists today).
Bucket: master · Reference & rules
Tier: 2 stage engine
Status: active
Origin: seeded; edited rarely.
Usage: deals reference it; new sales motions add rows here.
Columns:
- id: Primary key.
- slug: Stable machine identifier for the pipeline (the single live one is `default-sales`).
- name: Human-readable pipeline name ("Default sales").
- kind: Pipeline category label; not read by application code, which selects the oldest active pipeline instead.
- active: Whether the pipeline is selectable; deal-creating flows pick the oldest active pipeline as the default.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 1 · reads 507 · inserts 1 (stamped 28 Aug 2026)

### company_os.pipeline_stages
One row is: one stage in one pipeline, ordered.
Bucket: master · Reference & rules
Tier: 2 stage engine
Status: active
Origin: seeded with the pipeline; edited rarely.
Usage: deals carry `stage_id`; stage funnels and boards read the ordering.
Columns:
- id: Primary key.
- pipeline_id: FK to pipelines; the pipeline this stage belongs to.
- name: Stage display name; the default sales pipeline runs New, Contacted, Discovery, Proposal, Contract Sent, Won, Lost.
- position: 0-based ordering of the stage within its pipeline; the lowest position is where new handoff deals land.
- is_won: Marks the terminal won stage; moving a deal into it sets deals.status to won.
- is_lost: Marks the terminal lost stage; moving a deal into it sets deals.status to lost and requires a lost_reason.
- default_probability: Forecast percentage a deal takes when it enters this stage, 0-100; null leaves the deal's own value alone. Applied on entry only, so a later manual override sticks.
- created_at: Row creation time.
Evidence: rows 7 · reads 1,085 · inserts 7 (stamped 28 Aug 2026)

### Deliver

### company_os.tasks
One row is: one unit of internal work on a board, in a sprint, or standalone.
Bucket: transactional · Client delivery & work
Tier: 2 stage engine
Status: active
Origin: work-management flows; the database logs stage moves to `task_stage_log` (O2.162).
Usage: boards and sprint views (2,855 reads).
Reuse: internal work items are tasks; client-facing roadmap work is `client_backlog_items`.
Columns:
- id: Primary key.
- title: Card title shown on the board.
- description: Longer free-text body of the card.
- board_id: FK to boards; the task board the card lives on.
- board_column_id: FK to board_columns; the kanban column the card currently sits in.
- sprint_id: FK to sprints; the sprint the card is committed to, null for backlog; open cards can roll over when a sprint closes.
- epic_id: FK to epics (on delete set null); the epic this card is grouped under, or null. The board's larger-feature filter axis.
- position: Float ordering of the card within its column (fractional inserts avoid renumbering).
- assignee_id: FK to people; who the card is assigned to.
- created_by: FK to people; who created the card.
- status: Whether the card is open, finished, or closed without being done; moving into a done column sets done, into a Not Doing column sets not_doing. Valid values: [open, done, not_doing].
- priority: Card priority, defaulting to p3. Valid values: [p1, p2, p3].
- due_date: Date the card is due; drives the board digest cron.
- completed_at: Timestamp when the card was marked done; cleared if reopened.
- internal: Internal-only flag; the client-facing board view hard-filters to `internal = false`.
- subject_type: Polymorphic link slot - one link per card, a coaching commitment or a client roadmap item, never both. Valid values: [coaching_commitment, client_backlog_item].
- subject_id: UUID of the linked subject row named by `subject_type`; moving a commitment-linked card to done marks the coaching commitment kept.
- metadata: JSONB card extras, e.g. `assigned_at` stamp for the New chip and `source: 'agent'` for the AGENT badge.
- archived_at: Soft-delete timestamp; null means the card is active.
- archived_by: Free-text label of who archived the card.
- created_at: Row creation time.
- updated_at: Last modification time.
- parent_task_id: FK to tasks; set on subtasks, making the card a checklist item under the parent card.
- human_tokens: Human-token allotment estimated on the card (and on each subtask), the board's unit of work sizing.
- stage_moved_by: Who is moving the card, set in the same statement as board_column_id or sprint_id; a trigger copies it to task_stage_log.moved_by and clears it. Null means the writer did not say (O2.162, ADR-0011).
- stage_move_note: Why the card is moving, set with the move; copied to task_stage_log.note by a trigger and cleared (O2.162).
- stage_move_kind: The log kind of a sprint change, null meaning sprint_move; sprint_rollover for the sprint close. Set with sprint_id and cleared once logged (O2.162). Valid values: [sprint_move, sprint_rollover].
Evidence: rows 103 · reads 2,855 · inserts 103 (stamped 28 Aug 2026)

### company_os.client_backlog_items
One row is: one client-visible backlog item on a client roadmap.
Bucket: transactional · Client delivery & work
Tier: 2 stage engine
Status: active
Origin: delivery planning with clients.
Usage: client roadmap surfaces (1,617 reads); groups via `client_roadmap_groups`.
Reuse: client-facing delivery scope lives here, keyed to the client's company.
Columns:
- id: Primary key.
- company_id: FK to companies; the client whose AI Program roadmap this item is on.
- group_key: Roadmap section the item sits in, matching a `client_roadmap_groups.key` for the company; code validates the key against the company's own groups (the original hardcoded five-section check survives only as a seed template).
- ref: Stable seed reference like `F1`/`R1` for Edge8-authored items, unique per company; null for client-proposed items.
- title: The backlog item's name.
- who: Which client people the item affects (free text, e.g. names or "Everyone").
- today_state: How the work is done today — the manual process the item replaces.
- build_desc: What Edge8 would build.
- needs: Array of prerequisites (dependency refs like `F1`, API access, client inputs).
- token_low: Low end of the human-token estimate for the build.
- token_high: High end of the human-token estimate.
- edge8_priority: Edge8's proposed priority; the client's `client_priority` wins when set. Valid values: [now, next, later, park].
- client_priority: The client's own priority choice from the portal, overriding `edge8_priority` when set. Valid values: [now, next, later, park].
- client_note: The client's comment on the item, written from the portal.
- source: Who authored the item — Edge8 seeds or a client proposal awaiting acceptance. Valid values: [edge8, client].
- status: Item lifecycle on the roadmap. Valid values: [proposed, accepted, active, shipped, parked].
- sort_order: Edge8's ordering within a group; the admin views sort by it.
- archived_at: When the item was archived (soft delete); null means live.
- archived_by: Who archived the item.
- created_at: Row creation time.
- updated_at: Last modification time.
- client_sort_order: The client's dragged ordering within a group; the portal orders by `coalesce(client_sort_order, sort_order)` so un-reordered groups fall back to Edge8's order.
- ai_program_id: FK to ai_programs; null means company-wide, set means the item belongs to one AI Program (HTT Phase 1, backfilled only for single-program companies).
Evidence: rows 43 · reads 1,617 · inserts 43 (stamped 28 Aug 2026)

### company_os.meetings
One row is: one meeting or meeting-note record — calendar meetings and folded-in notes distinguished by `source`.
Bucket: transactional · Client delivery & work
Tier: 2 stage engine
Status: active
Origin: calendar sync and note flows; `meeting_notes` was folded in 28 Aug 2026 as `source='notes'` rows with ids preserved.
Usage: meeting views, action items, transcripts (via `call_transcripts`), and the polymorphic `meeting_associations` list of what a meeting is about.
Reuse: anything meeting-shaped is a row here with a `source` value, not a new table.
Columns:
- id: Primary key.
- source: Where this record came from; `notes` rows carry the folded meeting_notes client-notes workflow, `review` rows are performance-review calls, `training` rows are taught training sessions written by the training entity through crm's writer. Valid values: [lark, thoughtflow, manual, zoom, google, other, notes, coaching, review, training].
- external_id: Identifier in the source system (e.g. the Zoom recording uuid); the idempotency key for importers.
- title: Meeting title; for notes rows the AI summarizer fills it only when blank.
- meeting_type: Canonical meeting taxonomy, coerced on every write by the `meetings_normalize_type` trigger so imports can never introduce a new type; Training since English Program PR 5, English Training since 2026-10-26, AI Program Review since 2026-10-30. Valid values: [Sales, 1-1, Leadership Sync, Vendor Call, General, Performance, Team Ceremony, Training, English Training, AI Program Review].
- summary: Readable meeting summary (AI-generated Markdown for client notes); null when `summary_encrypted` is true.
- summary_encrypted: When true the readable summary is absent and the text sits encrypted in `summary_ciphertext`; app writes always set it false.
- summary_ciphertext: Encrypted summary text for rows imported with an encrypted summary; unreadable to the app and the NL-to-SQL assistant.
- transcript_url: Link to the transcript in the source system.
- recording_url: Link to the recording (Zoom share URL for zoom rows).
- minutes_url: Link to the minutes document (e.g. Lark Minutes) in the source system.
- owner_id: FK to people; the internal owner/host of the meeting.
- started_at: When the meeting started; the canonical meeting date (notes rows store UTC midnight and surfaces show only the date part).
- ended_at: When the meeting ended.
- duration_seconds: Meeting length in seconds, from the source system.
- metadata: JSONB side-channel: raw transcript stash for re-summarizing, `source_meeting_type` preserved by the taxonomy trigger, and importer bookkeeping.
- created_at: Row creation time.
- updated_at: Last modification time.
- company_id: FK to companies; the client company the meeting is with - non-null is what makes a row a "client meeting" on the admin and portal surfaces.
- attendees: Array of attendee names, entered by an admin or extracted from the transcript by the summarizer.
- published_at: When the meeting summary was published to the client portal; null means draft (admin-only).
- ai_status: State of the AI summary pipeline for the row. Valid values: [pending, ready, failed].
- ai_error: Error message recorded when the AI summarizer fails (it never throws).
- ai_model: Which Claude model produced the current summary.
- source_file_path: Storage path of the uploaded transcript file; removed from storage when the meeting is deleted.
- source_file_name: Original filename of the uploaded transcript, shown on the details page.
- created_by: Email of the admin who created the row (text, not a FK).
- archived_at: Soft-delete timestamp; null means the row is active.
- ai_program_id: FK to ai_programs; optional AI Program tag scoping the meeting - null means company-wide (the default).
Evidence: rows 336 · reads 1,664 · inserts 386 (stamped 28 Aug 2026)

### company_os.sprints
One row is: one sprint window for the internal team.
Bucket: other · Plans & designs
Tier: 2 stage engine
Status: active
Origin: work-management flows.
Usage: task grouping and sprint views (973 reads).
Columns:
- id: Primary key.
- board_id: FK to boards; the board this sprint belongs to.
- name: Sprint name shown in the board header.
- goal: The sprint goal, part of the sprint brief.
- starts_on: First day of the sprint.
- ends_on: Last day of the sprint.
- status: Whether the sprint is running or finished; closing a sprint rolls open cards into the next one. Valid values: [active, closed].
- closed_at: Timestamp when the sprint was closed.
- sort_order: Ordering of sprints on a board; queries take the first active sprint in this order.
- created_at: Row creation time.
- updated_at: Last modification time.
- meeting_id: FK to meetings; the attached sprint meeting whose transcript the brief is extracted from (attach first, then pull).
- focus_improvement: Sprint-brief field: what to improve this sprint, editable and AI-draftable from the attached meeting.
- going_well: Sprint-brief field: what is going well, editable and AI-draftable from the attached meeting.
- meeting_summary: Sprint-brief field: this client's slice of the attached meeting, drafted by `extractSprintBrief` and saved only on explicit user action.
- week: The company sprint week the sprint belongs to: the ISO year and week of its first day (`2026-W38`), one per board (partial unique index with board_id). The weekly routine and createSprint set it; the Workboard and the planning page filter on it. Null on a sprint without a start date.
- locked_at: Set by Finish planning on the planning page: the committed scope. Name, goal and card commitments stay read-only in the planning strip until unlocked (null).
Evidence: rows 9 · reads 973 · inserts 11 (stamped 28 Aug 2026)

### company_os.epics
One row is: one epic, a board-scoped grouping of cards into a larger feature.
Bucket: other · Plans & designs
Tier: 2 stage engine
Status: active
Origin: work-management flows (board toolbar / manage-epics drawer).
Usage: card grouping and the board epic filter, orthogonal to columns (stage) and sprints (time).
Reuse: the "larger feature" axis for board cards; time-boxed grouping is `sprints`, stage is `board_columns`.
Columns:
- id: Primary key.
- board_id: FK to boards; the board this epic belongs to.
- name: Epic name shown on the chip and in the filter.
- description: Optional longer description of the epic.
- color: Accent color for the chip/filter dot; one of the lib/boards EPIC_COLORS palette. Null falls back to the first entry.
- status: active or archived; an archived epic drops out of the toolbar filter but still resolves on any card tagged with it. Valid values: [active, archived].
- sort_order: Ordering of epics on a board; new epics also cycle the default color by this index.
- archived_at: Timestamp when the epic was archived; null while active.
- archived_by: Audit label of who archived the epic.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 0 · reads 0 · inserts 0 (new 1 Sep 2026)

### Measure

### htt.man_hour_entries
One row is: one logged span of human hours with a rate, attributed to a person, repo, and client.
Bucket: transactional · Effort & value measurement
Tier: 2 stage engine
Status: active
Origin: manual and scripted logging alongside the PR-based minting. TODO(owner): confirm current intake path.
Usage: effort reporting next to token entries (656 reads).
Reuse: hour-shaped effort evidence goes here; PR-shaped evidence is `pull_requests`. Hours never surface as a UI unit in the tracker.
Columns:
- id: Primary key.
- person_id: FK to people; the contributor whose hours these are; nullable so non-registered, non-excluded contributors are kept rather than dropped.
- company_id: FK to companies; denormalized owning company for per-day billing rollups.
- repo_id: FK to htt.repos; the repo the hours were worked on.
- primary_role: Free-text role label for the contributor on this entry; the session ingest writes null.
- hours: The day's final delivered hours (numeric 6,2), the canonical delivery-debit figure: the human-hours rule's budget-split result on `auto_session` rows, or the person's override on `manual` rows.
- measured_hours: Hands-on hours the rule measured for this person, repo and day before the budget split; null on rows that predate the rule or were entered by hand.
- evidence: What the measured figure rests on: session count, total measured across repos, the other repos' shares, the budget and timezone applied.
- needs_review: True when the stored hours could not be measured (no session evidence) and a person should confirm or correct the day.
- occurred_on: Calendar day the hours were worked; part of the auto-session dedup key.
- occurred_hour: Clock hour of the entry, an integer 0-23; the session ingest pins it to 0 as a stable per-day slot for the (person, repo, day) dedup.
- source: How the entry was recorded; `auto_session` rows are unique per (person, repo, day). Valid values: [auto_session, manual].
- description: Free-text note describing the work.
- rate_cents: Optional billing rate in cents applied to the hours.
- currency: Currency code for `rate_cents`; defaults to `AUD`.
- status: Billing lifecycle state. Valid values: [recorded, approved, invoiced, paid, excluded].
- started_at: Precise client-provided git-pull instant that started the session; source of the duration metric (PR timestamp minus this); null for legacy rows and contributes 0.
- created_by: Audit label (text) of who or what created the row.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 258 · reads 656 · inserts 536 (stamped 28 Aug 2026)

### htt.work_sessions
One row is: one Claude Code session on one tracked repo, with the intervals the contributor was actually active and its token total.
Bucket: transactional · Effort & value measurement
Tier: 2 stage engine
Status: active
Origin: telemetry ingest (the edge8-telemetry plugin and the local transcript backfill), keyed on the session UUID.
Usage: the raw input of the human-hours rule; `man_hour_entries` auto rows are recomputed from these per person and local day.
Reuse: session-shaped effort evidence goes here; the day-grain result is `man_hour_entries`, never a second per-day table.
Columns:
- id: Primary key.
- company_id: FK to companies; the repo's owning client, denormalized for per-company reads.
- repo_id: FK to htt.repos; the repo the session worked on.
- person_id: FK to people; the contributor, resolved from their git email; null when unknown.
- session_id: Claude Code session UUID; the idempotency key, so a re-ingest updates rather than duplicates.
- tool: The tool that produced the session, e.g. claude-code.
- started_at: First message instant.
- ended_at: Last message instant.
- active_intervals: JSON array of {start, end} ISO instants during which ANY transcript line flowed without a 30 minute gap (legacy clock, includes AI and tool output); kept for comparison, no longer the billed basis.
- human_turns: JSON array of {t, branch, run_end}: the instant and git branch of every line the contributor typed, never AI or tool output, and when the AI went quiet after it. The hours rule (v2) builds 10-minute runs from these, unions them across the person's sessions and repos for the day, and apportions the day to repos and PRs by turn share. Empty for sessions recorded before edge8-telemetry 1.4.0.
- tokens_total: Deduplicated input + output + cache-creation tokens the session used.
- occurred_on: The session's start day in the contributor's timezone.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: new table (7 Sep 2026)

### htt.session_prompts
One row is: one message in a Claude Code session: when, on whose account and on which repo, never what it said. Turns Claude starts on its own are reported the same way.
Bucket: transactional · Effort & value measurement
Tier: 2 stage engine
Status: active
Origin: Claude Code's own event export, switched on in the organization's Claude settings and received at `/api/telemetry/claude/`; nothing is installed on a contributor's machine.
Usage: the token count on trial (I2.326) only: where a session was picked up again after a merge, and which session a pull request without session lines came from. It must not feed `man_hour_entries`.
Reuse: message instants from Claude's export go here; a finished session with its intervals and token total is `work_sessions`.
Columns:
- session_id: Claude Code session UUID, lower case; matches pull_requests.session_id. Primary key with sent_at, so a repeated delivery adds nothing.
- sent_at: When the message was sent, by the clock of the machine Claude ran on.
- person_id: FK to people; resolved from the email of the Claude account. Null when nobody claims that email.
- repo_id: FK to htt.repos; the repo the session was opened in. Null when it was opened outside a repo.
- created_at: Row creation time.
Evidence: new table (28 Dec 2026)

### htt.repos
One row is: one tracked repository, internal or client-owned.
Bucket: master · Assets & code
Tier: 2 stage engine
Status: active
Origin: tracker admin; nightly sync reads the roster. The `human-tokens` service account must be a collaborator by username or sync 404s.
Usage: 12 tables reference it; every PR and token entry keys to a repo.
Columns:
- id: Primary key.
- ai_program_id: FK to company_os.ai_programs: the AI Program this repo belongs to. A program owns any number of repos (X.1); every delivery figure is summed over them.
- company_id: FK to company_os.companies; denormalized owning-company scope used for RLS-style filtering and rollups.
- slug: URL slug, unique per company when set; backfilled as kebab-case of `name` for slug-based repo lookups.
- name: Display name of the tracked repo/engagement.
- github_repo: GitHub `owner/name` the sync and telemetry ingest resolve against; unique when set.
- github_repo_id: Numeric GitHub repository id from the API.
- github_repo_aliases: Historical `owner/name` values (renames, org transfers) that telemetry ingest also matches, so a rename does not orphan past records; explicit per repo, never auto-enrolls.
- roi_metric_name: Name of the repo's FAST-goal ROI metric.
- roi_metric_unit: Unit of the ROI metric. Valid values: [count, money, percent].
- roi_metric_baseline: ROI metric value before the engagement started.
- roi_metric_target: ROI metric value the engagement aims for.
- roi_metric_period: Reporting period of the ROI metric. Valid values: [monthly, quarterly, annual].
- started_at: Engagement lifecycle start instant.
- ended_at: Engagement lifecycle end instant.
- status: Engagement lifecycle state. Valid values: [planned, active, ramping, paused, complete, archived].
- last_synced_at: Most recent PR `updated_at` seen by the GitHub PR sync; advanced after each upsert batch.
- live_url: Live site URL mirrored from the GitHub repo homepage field during PR sync; null when the repo has no homepage set.
- created_by: Audit label (text) of who or what created the row; the tracker's auth.users linkage was dropped in the edge8 port.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 21 · reads 7,920 · inserts 23 (stamped 28 Aug 2026)

### htt.token_allocations
One row is: one allotment of tokens to a client engagement — the "allotted" side of burnt/allotted/unburnt.
Bucket: other · System config & plumbing
Tier: 2 stage engine
Status: active
Origin: tracker admin when an engagement is set up or topped up; company_os.record_referral_commission appends a referral_credit row when a referred client pays.
Usage: wallet and burn-down reporting.
Columns:
- id: Primary key.
- seq: Monotonic identity sequence; the table is append-only and the current allocation is the highest-seq row per company, unambiguous even when `set_at` ties.
- company_id: FK to companies; the client company whose allotted token pack this row sets.
- tokens: Allotted pack size in tokens (numeric so tenths are possible; UI shows whole); null on the latest row means the pack was removed.
- set_by_email: Email of the Edge8-internal user who set the value, taken from the verified session, never typed input; `QuickBooks sync` on a referral credit that accrued by itself.
- set_at: When this allocation row was recorded.
- kind: Why this Bought figure was set: purchased, referral_credit, retreat, complimentary, invoiced or correction; null on rows imported before the admin control existed.
- reason: Free-text reason typed by the admin who set the figure, shown under the Bought tile and in the allocation history.
Evidence: rows 8 · reads 73 · inserts 8 (stamped 28 Aug 2026)


### htt.delivered_additions
One row is: one addition to a client's Delivered human tokens made by hand, for work that did not run through Claude (meetings, deep work, requirement writing, research).
Bucket: other · System config & plumbing
Tier: 2 stage engine
Status: active
Origin: admin "Add delivered" control under the Human Tokens band on the company page.
Usage: summed into Delivered and Balance on the admin, team and portal hubs; not part of the leverage denominator.
Columns:
- id: Primary key.
- seq: Monotonic identity sequence; orders the history unambiguously even when `set_at` ties.
- company_id: FK to companies; the client company whose Delivered figure this row raises.
- hours: Human tokens added, in hours (the unit the band shows as Delivered); always positive.
- kind: What the work was: meeting, deep_work, requirements, research or other.
- reason: Free-text reason typed by the admin, shown under the Delivered tile and in the history.
- set_by_email: Email of the Edge8-internal admin who added the row, taken from the verified session, never typed input.
- set_at: When the addition was recorded.
### htt.engineer_keys
One row is: one issued engineer access key — the hash of the `e8k_` credential a contributor's machine holds, which mints GitHub tokens for git and authenticates that machine's Claude Code telemetry.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: issued by edge8-github-app-tracker (`POST /api/admin/keys`), which stores only the hash and shows the secret once. Created empty here on 2026-09-11; the live keys arrive with the tracker's own database move, never by copying hashes through a terminal or a transcript. Once that lands, `tracker.engineer_keys` becomes a view over this table and the tracker keeps writing it unchanged.
Usage: read by `/api/telemetry/sessions/` on every delivered Claude Code session to authenticate the machine and name the contributor; read by the tracker's own key mint, beacon and admin list.
Reuse: any Edge8 service that needs to know which machine is calling authenticates with the same `e8k_` key and verifies it here, rather than minting a second credential or distributing a shared secret.
Do not: grant it to reporting roles or join it into analytics (it is a credential verifier, not business data, though note `supabase_read_only_user` holds `pg_read_all_data` and `rolbypassrls`, so withholding the grant states intent rather than enforcing it); store the key secret itself; treat `member` as the contributor's identity without resolving it through `htt.resolve_contributor`.
Columns:
- key_id: Primary key; the public half of the credential (`e8k_<8 hex>`), sent in full as `e8k_<id>_<secret>` and split back out on lookup.
- key_hash: sha256 hex of the whole presented key. The secret is shown once at issue and never stored, so a leak of this table does not yield a usable key.
- member: Company email the key was issued to. A deliberate exception to the "reference people.id" rule: a key is issued by a separate service before the holder necessarily exists in `company_os.people`, so callers resolve it to a person at read time.
- status: Whether the key still authenticates; revoking is how a machine or a departing contributor is cut off. Valid values: [active, revoked]
- issued_at: When the key was issued, as a UTC ISO-8601 string. Text rather than timestamptz to match the tracker's schema exactly.

### htt.client_identities
One row is: one mapping from a tracker client to identifying handles (GitHub org, names) used by the sync.
Bucket: master · Customers & partners
Tier: 2 stage engine
Status: active
Origin: tracker admin.
Usage: attribution joins in the sync and reporting.
Columns:
- id: Primary key.
- repo_id: FK to htt.repos; scope of the identity row; null applies the identity to every repo (global).
- git_email: Client/owner git commit email; matched case-insensitively to exclude owner commits from attribution and to classify self-reported effort as owner work.
- github_login: Client/owner GitHub login; matched case-insensitively against `pull_requests.author_login` to classify a PR as owner (client) rather than Edge8 work.
- label: Human-readable label for the identity (who this email/login is).
- created_at: Row creation time.
Evidence: rows 20 · reads 52 · inserts 40 (stamped 28 Aug 2026)

### Collect

### company_os.invoices
One row is: one invoice mirrored from QuickBooks — QuickBooks is the system of record; this row is for visibility and joins.
Bucket: transactional · Revenue documents
Tier: 2 stage engine
Status: active
Origin: QBO sync only (`source`, `external_id`, `synced_at`, `lines` jsonb). Never hand-written.
Usage: revenue views and AR aging via `balance_cents` (2,204 reads; heavily rewritten by sync).
Reuse: invoice-shaped features read this mirror; changes to actual invoices happen in QuickBooks.
Do not: write invoices here; build credit notes or dunning on the mirror.
Columns:
- id: Primary key.
- company_id: FK to companies; the client the invoice bills, mapped from QuickBooks customer ids stored in `companies.metadata` (null when the QBO customer is unmapped, in which case `customer_name` identifies it).
- source: Sync source system; currently always `quickbooks` (the table is a read-only QuickBooks mirror, QBO is the source of truth).
- external_id: The bare QuickBooks invoice id within its realm; part of the `(source, entity, external_id)` upsert key the sync writes onto.
- doc_number: Invoice document number as shown in QuickBooks.
- txn_date: Invoice transaction date from QuickBooks.
- due_date: Payment due date from QuickBooks; a positive balance past this date derives `overdue` status.
- currency: Lowercase ISO currency code of the invoice, default `usd`.
- amount_cents: Invoice total in minor units.
- balance_cents: Outstanding balance in minor units; zero derives `paid` status.
- status: Derived at sync time from the memo, balance, and due date, never stored back to QBO. Valid values: [paid, open, overdue, voided].
- memo: QuickBooks private memo field; a `void` marker here derives `voided` status, and the column is never selected in the client portal (privacy hard line).
- payment_link: Client-facing pay URL; always null today (no QuickBooks payment-link source is wired up), and the portal omits its Pay button when null.
- lines: JSONB array of invoice line items (`description`, `quantity`, `rate`, `amount`, `item_name`) shown to clients in the portal.
- synced_at: When the QuickBooks sync last upserted this row.
- created_at: Row creation time.
- updated_at: Last modification time.
- customer_name: QuickBooks customer display name; identifies invoices whose customer has no mapped company.
- entity: Which QuickBooks company (realm) the invoice comes from; part of the upsert key because QBO invoice ids are per-realm. Valid values: [edge8, aio].
- deal_id: FK to deals; the deal this invoice bills, linked by hand from the deal detail so won amounts can be checked against billing. QuickBooks knows nothing of it.
- kind: What the invoice bills. Valid values: [recurring, project]. Set by the QuickBooks sync from the line items (retainer, monthly, subscription, staffing lines are recurring); null when the sync could not decide.
Evidence: rows 214 · reads 2,204 · inserts 217 (stamped 28 Aug 2026)

### company_os.orders
One row is: one Stripe checkout order for a product, with fees, tax, FX, and refunds captured.
Bucket: transactional · Revenue documents
Tier: 2 stage engine
Status: active
Origin: Stripe webhook flows (`stripe_session_id`, `stripe_payment_intent_id`).
Usage: product sales reporting (3,682 reads).
Reuse: one-off purchases are orders; recurring is `subscriptions`.
Columns:
- id: Primary key.
- person_id: FK to people; the buyer.
- product_id: FK to products; the product or event ticket tier purchased.
- payment_method: How payment was taken: `stripe` for checkout orders (Stripe-driven flow), `manual` for admin-recorded roster payments, `offline_vn` in legacy data.
- stripe_session_id: Stripe Checkout session id stamped at session-create time; the webhook resolves orders by it.
- stripe_payment_intent_id: Stripe PaymentIntent id, written by the webhook when payment succeeds.
- stripe_customer_id: Stripe Customer id; not written by any checkout flow in this codebase (carried over from the aio-website order schema).
- amount_cents: Order total in minor units in the native currency.
- tax_cents: Tax portion in minor units; written as 0 by the manual roster-payment action.
- currency: Lowercase ISO currency code of the order.
- status: Checkout lifecycle, flipped by the Stripe webhook guarded by current status (pending to paid or expired; an expired order can still flip to paid via payment recovery). Valid values: [pending, paid, expired, refunded].
- seat_hold_expires_at: When the 30-minute Stripe Checkout seat hold for an event registration lapses.
- refunded_cents: Refunded amount in minor units, shown on the admin orders list.
- affiliate_id: FK to affiliates; attribution used to mint a commission ledger row when a commission-type code converts.
- metadata: JSONB context stamped by the checkout flow (e.g. `type` of `event_registration` or `token_pack`, `registration_id`, `token_purchase_id`); the webhook deliberately never overwrites it.
- created_at: Row creation time.
- updated_at: Last modification time; doubles as paid-at on the webhook's status flip.
- amount_usd_cents: USD-normalized total derived via FX at write time so cross-currency sums are safe; commission gross uses it when set.
- stripe_fee_cents: Stripe processing fee in minor units; no reads or writes anywhere in this codebase (legacy aio-website column). TODO(owner): confirm whether anything still populates it.
- fx_rate: Native-to-USD conversion rate; no reads or writes anywhere in this codebase (legacy aio-website column). TODO(owner): confirm whether anything still populates it.
- vnd_amount: Order amount in Vietnamese dong; no reads or writes anywhere in this codebase (legacy aio-website column for `offline_vn` payments). TODO(owner): confirm whether anything still populates it.
Evidence: rows 8 · reads 3,682 · inserts 17 (stamped 28 Aug 2026)

### company_os.subscriptions
One row is: one Stripe subscription for a person and product.
Bucket: transactional · Revenue documents
Tier: 2 stage engine
Status: waiting
Origin: Stripe webhook flows; empty until the first recurring product sells.
Usage: none yet; read by product surfaces (304 reads against empty).
Columns:
- id: Primary key.
- person_id: FK to people; the subscriber.
- product_id: FK to products; the recurring product subscribed to.
- stripe_customer_id: Stripe Customer id behind the subscription (Stripe-driven table; currently an empty scaffold with no writer in this codebase).
- stripe_subscription_id: Stripe Subscription id linking the row to the Stripe object.
- status: Subscription lifecycle status, Stripe-shaped; no writer exists in this codebase yet.
- current_period_end: End of the current Stripe billing period.
- cancel_at_period_end: Whether the subscription is set to cancel at period end instead of renewing.
- affiliate_id: FK to affiliates; attribution for the referral program.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 0 · reads 304 · inserts 0 (stamped 28 Aug 2026)

### company_os.products
One row is: one sellable product or ticket tier, Stripe-linked, optionally tied to an event.
Bucket: master · Products & offerings
Tier: 2 stage engine
Status: active
Origin: product admin flows.
Usage: checkout, event ticketing, order joins (3,807 reads).
Reuse: new sellables are rows with `type`/`tier`, not new tables.
Columns:
- id: Primary key.
- type: Product kind; code writes `event` for event ticket tiers, and the `public_retreats` view treats `type = 'event'` rows grouped by `cohort_slug` as public retreats.
- slug: Globally unique URL identifier; event tiers are namespaced under the parent event's slug with a numeric suffix on collision.
- title: Display name of the product or ticket tier.
- subtitle: Secondary display line under the title; not referenced anywhere in this codebase (legacy catalog field).
- description: Longer description shown on admin product and event tier views.
- date_start: Start date for retreat-style products; shown on the admin products list and in the retreat confirmation email.
- date_end: End date for retreat-style products.
- location: Venue or city label for retreat-style products.
- capacity: Per-tier seat cap, independent of the event's overall capacity.
- cohort_slug: Groups tier products into one retreat cohort; the `public_retreats` view aggregates by it and survey responses are tagged with it.
- tier: Tier identifier within an event or cohort (slugified title with underscores).
- payment_method_local_vn: Whether local Vietnamese payment is offered for the product; not referenced anywhere in this codebase (legacy aio-website flag).
- stripe_product_id: Mirrored Stripe Product id; not read by checkout in this codebase.
- stripe_price_id: Mirrored Stripe Price id; deliberately unused by event checkout, which prices from `amount_cents` via inline `price_data` because mirrored ids may belong to another Stripe account (caio-coach).
- amount_cents: Price in minor units in the native currency; 0 means a free tier that skips Stripe entirely.
- currency: Lowercase ISO currency code of the price.
- active: Whether the product or tier is currently purchasable; inactive tiers are hidden and rejected at registration.
- created_at: Row creation time.
- updated_at: Last modification time.
- service_line_id: FK to service_lines; categorizes the product under a business offering.
- amount_usd_cents: USD-normalized price used for cross-currency display and sorting (admin products list, retreat "from" price).
- event_id: FK to events; set on `type = 'event'` rows to mark the tier as belonging to that event.
- sort_order: Display order of tiers within an event.
Evidence: rows 28 · reads 3,807 · inserts 31 (stamped 28 Aug 2026)

### company_os.service_lines
One row is: one service line the company sells, used to categorize deals and products.
Bucket: master · Products & offerings
Tier: 2 stage engine
Status: active
Origin: seeded; edited rarely.
Usage: deal and product categorization (506 reads).
Columns:
- id: Primary key.
- slug: Unique short identifier for the service line.
- name: Display name of the service line (a business offering such as staffing or AI program, referenced by `deals.service_line_id` and `products.service_line_id`).
- business_unit: Which business unit the service line belongs to; only surfaced through the NL-to-SQL schema docs, no direct app reads.
- description: What the offering covers.
- active: Whether the service line is currently offered.
- created_at: Row creation time.
Evidence: rows 8 · reads 506 · inserts 8 (stamped 28 Aug 2026)

### company_os.fx_rates
One row is: one currency's current rate to USD.
Bucket: master · Reference & rules
Tier: 2 stage engine
Status: active
Origin: rate refresh job. TODO(owner): confirm refresh cadence and source.
Usage: FX normalization on deals and orders.
Columns:
- currency: Primary key; lowercase ISO currency code.
- rate_to_usd: Multiplier converting one unit of the currency to USD, used to derive `*_usd_cents` reporting values; refreshed opportunistically from the Frankfurter API when event P&L lines and deals are saved.
- updated_at: When the cached rate was last refreshed.
Evidence: rows 3 · reads 178 · inserts 3 (stamped 28 Aug 2026)

---

## Tier 3 — support tables (concise entries)

### Master · People & org structure

### company_os.positions
One row is: one job position definition in the org structure.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: HR admin; changes rarely.
Usage: 31,503 reads — the public careers site and org views make this one of the hottest tables.
Evidence: rows 31 · reads 31,503 · inserts 31 (stamped 28 Aug 2026)

### company_os.capacity_roles
One row is: one role the company sells hours of, with the hours per week it can give — a role, never a person.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: the Operations -> Capacity screen (entities/org), an admin action. Nothing else writes it.
Usage: the capacity forecast and the fit check on /admin/operations/capacity read it with capacity_commitments.
Reuse: any question of the form "can we take this work" reads supply from here. A role's supply is `hours_per_week` every week from `effective_from` on; to change it, edit the row (there is no history in v1).
Do not: add a person column, a per-person utilisation or anything that ranks people — capacity is modelled by role and hours only (house rule). A job opening is `job_requisitions`; the org chart's seat is `positions`.
Columns:
- id: Primary key.
- name: The role's name as the capacity screen shows it, e.g. "Senior engineer". Unique and never blank.
- position_id: The org-chart position this role corresponds to, referencing positions.id; optional, and cleared if the position is deleted.
- hours_per_week: Hours of work this role can give in a normal week, the supply the forecast compares commitments against. Zero or more.
- effective_from: The first date the supply counts from; before it the role supplies nothing.
- archived_at: When the role was archived. A non-null value hides it from the forecast and the pickers; rows are never hard-deleted.
- created_at: Row creation time.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.departments
One row is: one department in the org structure.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: HR admin; changes rarely.
Usage: org views and careers site (16,524 reads); 5 tables reference it.
Evidence: rows 9 · reads 16,524 · inserts 17 (stamped 28 Aug 2026)

### company_os.staff_assignments
One row is: one assignment of a team member to a client, project, or internal function for a period.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: staffing decisions in the admin.
Usage: who-works-on-what views (3,699 reads).
Evidence: rows 27 · reads 3,699 · inserts 42 (stamped 28 Aug 2026)

### company_os.person_qualifications
One row is: one person's sales qualification answers (goal, plan, challenge, timeline, budget, authority) as a person working the SDR queue recorded them.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: the Leads queue's Save qualification (entities/crm leads actions saveQualification, written through the org door's upsertPersonQualifications). Corrected 2026-10-09 (Z.11): this entry used to describe a certification record, which nothing stores here.
Usage: the GPCT fields on the Leads card and the person's CRM page (2,248 reads).
Reuse: the one record of a person's qualification answers. The inquiry-to-lead qualifier's suggestions live in inquiry_triage.gpct_suggested and reach this table only when a person presses Use these and Save.
Do not: write a model's suggestion here directly, or store a certification here.
Evidence: rows 1 · reads 2,248 · inserts 3 (stamped 28 Aug 2026)

### company_os.legal_entities
One row is: one of our legal entities (country, base currency, tax id).
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: Settings → Legal entities, the org entity's only writer: a Super Admin (org.legal-entities) creates a company and edits its name, legal name, country, type, base currency and active flag; Finance or a Super Admin (org.legal-registration) keeps the registration details current (tax number, business registration number, registered address, legal representative, jurisdiction, date of incorporation), as the law requires whenever they change. Every change is audited with who, when and the reason given. Seeded with three rows.
Usage: employment and invoicing joins; the red-invoice hint on every reimbursement claim reads the Vietnamese entity's legal name and tax code (552 reads).
Reuse: any fact about one of our own registered companies.
Do not: write it with SQL or from outside the org entity (the registration details are a legal record with a named owner per change), or store a client's company here (that is companies).
Columns:
- id: Primary key.
- slug: Stable short key for the entity, used in code and joins.
- name: The name people use for the company.
- legal_name: The registered legal name, exactly as on the registration certificate.
- country: The country of registration, ISO 3166-1 alpha-2.
- entity_type: The legal form (corporation, llc, …).
- base_currency: The currency the company keeps its books in, lowercase ISO 4217.
- tax_id: The tax number: Vietnam's tax code (mã số thuế), a US EIN, or the local equivalent. Null until entered.
- registration_number: The business registration number: Vietnam's enterprise code, a US state file number, or the local company number. Null until entered.
- registered_address: The official registered address, as on the registration certificate. Null until entered.
- legal_representative_person_id: The person (company_os.people) who legally represents the company (Vietnam's legal representative; a US officer or registered agent). Null until entered.
- jurisdiction: The province or state of registration. Null until entered.
- incorporated_on: The date of incorporation. Null until entered.
- active: Whether the company is currently operating.
- created_at: When the row was created.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: rows 3 · reads 552 · inserts 3 (stamped 28 Aug 2026)


### company_os.legal_entities_sensitive
One row is: one of our legal entities' bank account, split from `legal_entities` so the assistants, which may read that table, can never see it.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: Settings → Legal entities, entered by the entity's owner with a reason, audited. Never by SQL, a migration or an agent.
Usage: the return panel on an advance, for someone who owes money back. RLS on, no policies, service-role only.
Reuse: any other sensitive fact about one of our own registered companies.
Do not: put the account on `legal_entities`, grant it to an assistant role, or read it outside the org entity's door.
Columns:
- legal_entity_id: Primary key and FK to legal_entities; one account per company, kept if someone tries to remove the company.
- bank_name: The bank the company receives money at.
- bank_account_number: The company's account number.
- bank_account_holder: The account holder's name exactly as the bank has it.
- created_at: When the account was first entered.
- updated_at: When the account last changed.

### company_os.company_profile
One row is: one block of our own company profile content.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: admin edits.
Usage: profile surfaces (256 reads).
Evidence: rows 4 · reads 256 · inserts 4 (stamped 28 Aug 2026)

### company_os.core_values
One row is: one company core value.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: seeded; edited rarely.
Usage: culture surfaces and coaching context.
Evidence: rows 6 · reads 88 · inserts 6 (stamped 28 Aug 2026)

### company_os.coaching_profiles
One row is: one team member's coaching profile — the standing context a coach needs.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: coaching flows; the vestigial free-text fast_goal columns were dropped 28 Aug 2026 (FAST goals are `goals` rows now).
Usage: 8 tables reference it; the coaching workspace reads it heavily (8,913 reads).
Evidence: rows 13 · reads 8,913 · inserts 29 (stamped 28 Aug 2026)
Columns:
- preferred_time: The Saigon wall-clock time the member prefers for 1-1s, copied onto each scheduled row as starts_at. Null means no preference (K.34).
- proposed_one_on_one_on: A date proposed for the next 1-1 and not yet confirmed; cleared when the coach confirms it (which books it) or declines it. Null means no open proposal (K.32).
- proposed_by: Who proposed proposed_one_on_one_on, member or coach. Null when there is no open proposal (K.32).

### company_os.coaching_ocean_profiles
One row is: one person's OCEAN personality assessment result.
Bucket: master · People & org structure
Tier: 3 support
Status: active
Origin: assessment intake.
Usage: coaching context views.
Evidence: rows 4 · reads 289 · inserts 4 (stamped 28 Aug 2026)

### Master · Customers, candidates, vendors

### company_os.person_companies
One row is: one person-to-company relationship (role, primary contact flags) — the join that makes contacts work.
Bucket: master · Customers & partners
Tier: 3 support
Status: active
Origin: CRM flows.
Usage: 16,432 reads — contact lists and company pages.
Reuse: person↔org relationships extend here; never put a company FK directly on `people`.
Evidence: rows 313 · reads 16,432 · inserts 318 (stamped 28 Aug 2026)

### company_os.candidates
One row is: one candidate in the recruiting funnel (person-like entity; becomes a `people` row on hire).
Bucket: master · Candidates
Tier: 3 support
Status: active
Origin: application intake and sourcing.
Usage: ATS surfaces (6,860 reads).
Evidence: rows 285 · reads 6,860 · inserts 289 (stamped 28 Aug 2026)

### company_os.candidate_profile
One row is: one candidate's extended profile (resume-derived, broadly readable — nothing sensitive).
Bucket: master · Candidates
Tier: 3 support
Status: active
Origin: application intake and AI resume screening.
Usage: 20,658 reads — candidate pool, ranking, interview kits, the interview-panelist AI prompt.
Do not: add salary or PII here; that belongs in `candidate_sensitive`.
Evidence: rows 291 · reads 20,658 · inserts 291 (stamped 28 Aug 2026)

### company_os.vendors
One row is: one vendor or supplier with contact, bank, and tax details.
Bucket: master · Vendors
Tier: 3 support
Status: active
Origin: ops entry.
Usage: expense joins and vendor views (6,396 reads).
Evidence: rows 23 · reads 6,396 · inserts 23 (stamped 28 Aug 2026)

### Master · Products, brand, assets

### company_os.ai_programs
One row is: one AI program engagement definition for a client.
Bucket: master · Products & offerings
Tier: 3 support
Status: active
Origin: program setup flows.
Usage: 8 tables reference it; program surfaces (1,371 reads).
Evidence: rows 22 · reads 1,371 · inserts 24 (stamped 28 Aug 2026)

### company_os.talks
One row is: one talk in our speaking catalog.
Bucket: master · Products & offerings
Tier: 3 support
Status: active
Origin: events admin.
Usage: event agendas via `event_talks`.
Evidence: rows 4 · reads 145 · inserts 4 (stamped 28 Aug 2026)

### company_os.brands
One row is: one brand we operate under.
Bucket: master · Products & offerings
Tier: 3 support
Status: active
Origin: seeded; edited rarely.
Usage: 18,959 reads against 5 rows — hot config on marketing and public surfaces.
Evidence: rows 5 · reads 18,959 · inserts 6 (stamped 28 Aug 2026)

### company_os.brand_profiles
One row is: one brand's extended profile (voice, style, positioning) used by content tooling.
Bucket: master · Products & offerings
Tier: 3 support
Status: active
Origin: brand admin; `auto_publish` added 7 Sep 2026 for the writer agent.
Usage: content generation context (305 reads); the writer agent reads every step's instructions from here.
Reuse: a brand-level switch or rule for content tooling is a column here, keyed by brand.
Do not: hard-code a word count, lens or CTA in code; the profile is the spec.
Columns:
- brand_id: FK to brands; primary key, one profile per brand.
- positioning: What the brand is and what it sells.
- audience: Who the brand writes to.
- voice_md: Tone and how the brand sounds, in markdown.
- offer: What the brand sells.
- primary_cta: The default call to action.
- content_rules_md: Legacy content rules, superseded by the split fields below.
- updated_by: Who last saved the profile.
- created_at: Row creation time.
- updated_at: Last modification time.
- author_md: Who is speaking and the credentials to draw on.
- rules_md: Hard rules the writer never breaks.
- channels_md: Per-channel guidelines with an Active channels line and ## Blog / ## LinkedIn / ## Facebook / ## Email sections; the blog word range lives here.
- process_md: The writing process the writer agent enforces step by step.
- blog_styles_md: The blog style catalogue for this brand.
- editing_lens_md: The editing checklist (Dan Shipper lens) the edit step applies.
- seo_lens_md: The SEO checklist (Neil Patel lens) the SEO step applies.
- image_style_md: Palette, typeface and real-versus-AI guidance for images and exhibits.
- preferred_blog_types: Slugs from the shared blog style catalogue.
- preferred_image_styles: Slugs from the shared image style catalogue.
- preferred_social_styles: Slugs from the shared social style catalogue.
- auto_publish: When true a writer run that passes validate publishes the post and re-derives the channel assets with no human step; false (default) parks the run at ready.
- logo_on_dark_path: The brand logo for dark grounds, a path in the public `marketing` bucket; stamped by code on campaign images, never redrawn or recoloured. Null means the logo shipped in the app.
- logo_on_light_path: The brand logo for light grounds, a path in the public `marketing` bucket. Null means the logo shipped in the app.
- channel_templates: Per channel, the image layout (1, 2 or 4) and the arrangements the writer may choose from; `{}` (default) means the defaults in code.
Evidence: rows 2 · reads 305 · inserts 2 (stamped 28 Aug 2026)

### company_os.equipment
One row is: one physical asset we own (laptop, monitor, device).
Bucket: master · Assets & code
Tier: 3 support
Status: active
Origin: ops entry on purchase.
Usage: asset register and assignment views (1,601 reads). No depreciation or book value — deliberate; accounting lives in QuickBooks.
Evidence: rows 29 · reads 1,601 · inserts 32 (stamped 28 Aug 2026)

### company_os.company_github_orgs
One row is: one GitHub organization mapped to a client company.
Bucket: master · Assets & code
Tier: 3 support
Status: active
Origin: tracker setup.
Usage: HTT attribution joins.
Evidence: rows 5 · reads 14 · inserts 5 (stamped 28 Aug 2026)

### company_os.person_git_emails
One row is: one git author email mapped to a person, for PR attribution.
Bucket: master · Assets & code
Tier: 3 support
Status: active
Origin: tracker setup.
Usage: HTT attribution joins.
Evidence: rows 14 · reads 29 · inserts 14 (stamped 28 Aug 2026)

### Master · Reference & rules

### company_os.leave_policies
One row is: one leave policy (entitlement rules) applied to team members.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: HR admin; changes rarely. The accrual rules and the policy text live here and balances are computed from them (entities/time-off/lib/balance.ts).
Usage: leave balance math (662 reads).
Reuse: a client's own PTO policy for staff placed with them is one more row here, assigned through `team_members.leave_policy_id`; never a per-client table.
Columns:
- id: Primary key.
- name: Policy name as shown on every surface.
- auto_approve: Whether requests under this policy approve at submission or wait on the Requests board.
- year_basis: How the leave year is counted: calendar (resets 1 January) or anniversary (resets on the anniversary of the day accrual started, see counts_from). Valid values: [calendar, anniversary]
- accrual_cadence: How often hours post to the bank: none (no paid leave), monthly (last day of the month) or semi_monthly (15th and last day). Valid values: [none, monthly, semi_monthly]
- tiers: Entitlement by service year as a JSON array of {fromYear, hoursPerYear}, ascending; the tier in force is the last whose fromYear is at or below the current service year.
- hours_per_day: Length of one working day in hours; converts between the hours the bank is kept in and the days a page shows.
- min_increment_hours: Smallest unit of leave a request may take, in hours (1 for hourly policies, 4 for half days).
- carry_cap_hours: Most hours that survive the year-end check; null carries everything, 0 carries nothing.
- bank_leave_types: Which time_off leave types deduct from this bank (for instance vacation only, or vacation plus sick and personal).
- leave_types: The leave types this policy offers, in the order people see them, as a JSON array of {type, label, note}, plus days when the type gives a fixed number of paid days (shown beside a longer request, never a limit); an empty array offers every type under its usual name.
- honour_imported_balance: When true the balance walk starts from the opening balance recorded in leave_adjustments (source `legacy-import`) on 6 July 2026 instead of from the anniversary date; set for policies whose opening figures were reconciled with the client.
- counts_from: The day accrual and the leave year count from: probation_end (the first contract) or start_date. Valid values: [probation_end, start_date]
- policy_text: The policy as people read it, shown on the admin, team and client portal time-off pages. Plain text; blank lines separate paragraphs.
- created_at: Row creation time.
- updated_at: Last modification time.
Evidence: rows 2 · reads 662 · inserts 2 (stamped 28 Aug 2026)

### company_os.holidays
One row is: one public holiday relevant to leave calculation.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: should be seeded per country per year — currently empty, which is a data gap, not a dead table.
Usage: leave math will read it once populated.
Evidence: rows 0 · reads 113 · inserts 0 (stamped 28 Aug 2026)

### company_os.boards
One row is: one work board (kanban) definition.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: work-management admin.
Usage: board views (2,339 reads).
Evidence: rows 8 · reads 2,339 · inserts 8 (stamped 28 Aug 2026)

### company_os.board_columns
One row is: one column on one board, ordered.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: board admin.
Usage: board rendering (1,324 reads).
Evidence: rows 32 · reads 1,324 · inserts 32 (stamped 28 Aug 2026)

### company_os.board_members
One row is: one person's membership on one board.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: board admin.
Usage: board access and filters (1,991 reads).
Evidence: rows 27 · reads 1,991 · inserts 34 (stamped 28 Aug 2026)

### company_os.surveys
One row is: one survey definition.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: survey admin.
Usage: pulse and event surveys (2,217 reads).
Evidence: rows 9 · reads 2,217 · inserts 18 (stamped 28 Aug 2026)

### company_os.survey_fields
One row is: one question or field on one survey.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: survey admin.
Usage: survey rendering and answer joins (4,311 reads).
Evidence: rows 94 · reads 4,311 · inserts 166 (stamped 28 Aug 2026)

### company_os.tags
One row is: one tag label that can be attached to people (e.g. a program's students), used to build email audiences.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: created on first use from the Tags card on an admin contact page (contacts owns the table since 2026-09-15); a program's student marker is the first tag.
Usage: contact page Tags card; broadcast audiences filter on it.
Reuse: any "people who are X" marker a person sets by hand (a program, a community). Relationships that follow from data (client, prospect, team) are derived, never tagged.
Do not: tag companies (use company columns), or store a status that another table already records.
Columns:
- id: Primary key.
- label: The tag as shown in the admin, as first typed.
- slug: Unique lowercase key derived from the label; adding a tag with an existing slug reuses the row.
- kind: Optional grouping of tags; unused so far.
- color: Optional display colour; unused so far.
- created_at: Row creation time.
Evidence: rows 0 · reads 131 · inserts 0 (stamped 28 Aug 2026)

### company_os.taggables
One row is: one tag attached to one person.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: the contact page Tags card (add/remove), through contacts' writers.
Usage: contact page Tags card; broadcast audiences.
Reuse: attach a `tags` row to a person; unique on (tag_id, entity_type, entity_id).
Do not: attach to anything but people until a second entity type is agreed.
Columns:
- id: Primary key.
- tag_id: FK to tags; deleting the tag removes its attachments.
- entity_type: What kind of record the tag is on. Valid values: [person].
- entity_id: The id of the tagged record; a people.id when entity_type is person.
- created_at: When the tag was attached.
Evidence: rows 0 · reads 130 · inserts 0 (stamped 28 Aug 2026)

### company_os.requisition_loop_steps
One row is: one step in a requisition's interview loop plan.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: created 13 Aug 2026 with the interview-loop feature; written from the Interview loop card on /admin/talent/jobs/[id].
Usage: /admin/talent/jobs/[id] (the loop editor), /team/hiring (the loop per requisition), the interview kit (step name).
Reuse: a step's planned interviewers live in `requisition_loop_interviewers`; a booked interview links back through interviews.loop_step_id.
Evidence: rows 0 · reads 508 · inserts 1 (stamped 28 Aug 2026)

### company_os.requisition_loop_interviewers
One row is: one person planned to interview on one requisition loop step.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: dropped 27 Aug 2026 as empty while the loop editor still wrote it; restored 27 Sep 2026 so the editor can save interviewers. Written only by setStepInterviewers in entities/hiring/lib/ats/loop.ts.
Usage: /admin/talent/jobs/[id] interviewer picker; /team/hiring "loops I am in"; the interview kit lets a planned interviewer open and score the round.
Do not: treat as a booked seat; seats are interview_interviewers, materialised on scorecard submit.
Evidence: rows 0 (restored 27 Sep 2026)

### company_os.aio_pad_nightly_rates
One row is: the price of one night at one AIO Pad apartment, where it differs from the unit's base rate.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: aio-pad.com's own admin (aio-pad.com/admin, signed in by the site's admin only), writing with the service role. Company OS code never writes it. Clearing a price archives its row.
Usage: aio-pad.com's booking widget, its stay total and its Stripe checkout read the active rows; a night with no active row costs the base rate in aio-pad.com's code.
Reuse: read it for what a night was priced at; archived rows are past prices.
Do not: keep two active rows for the same unit and night (the unique index refuses it); hard-delete a row (archive it); store the base rate here.
Columns:
- id: Synthetic primary key.
- unit_slug: Which apartment. Valid values: [riverside-1br-40th-floor, riverside-2br-28th-floor]
- night: The night priced (the guest sleeps there that night and leaves the next day).
- price_usd: The price of that night in whole US dollars, at least 1.
- note: Why the night has this price (a holiday, a test), as the admin wrote it.
- created_at: Insert timestamp.
- created_by: The person who set the price (people.id), when the site knows it; null otherwise.
- updated_at: Last change, set by trigger.
- archived_at: When the price was cleared; null while it applies.
- archived_by: The person who cleared it (people.id), when the site knows it; null otherwise.

### Transactional · Revenue documents

### company_os.aio_pad_bookings
One row is: one guest's stay at one AIO Pad apartment (Lumiere Riverside, Thao Dien), from Stripe checkout opened to paid, cancelled or refunded.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: aio-pad.com (its own repository), its checkout route and Stripe webhook, writing with the service role. A 100%-off code writes a paid row with no Stripe session. Company OS code never writes it.
Usage: aio-pad.com's calendar (paid rows block dates) and checkout availability check; the Stripe webhook marks rows paid.
Reuse: read it for who stayed at the AIO Pad and when, joined to people for the guest. A retreat team's stay is a row here, not an event registration.
Do not: store the guest's name, email or phone here (they are the people row); hard-delete a row (cancel or refund it); add a second paid row for the same unit and nights (the exclusion constraint refuses it).
Columns:
- id: Synthetic primary key.
- person_id: The guest who booked (people.id), found by email or created by the site.
- unit_slug: Which apartment. Valid values: [riverside-1br-40th-floor, riverside-2br-28th-floor]
- check_in: First night of the stay.
- check_out: Departure day; the stay occupies check_in up to but not including check_out.
- num_guests: Guests staying, 1 to 4.
- nights: Nights booked (check_out minus check_in).
- amount_cents: The total charged, in cents (stay or hire plus add-ons); 0 for a comp booking.
- currency: ISO currency of amount_cents, lower case as Stripe writes it (usd).
- stripe_session_id: The Stripe Checkout session that took the payment; null for a comp booking.
- stripe_payment_intent_id: The Stripe payment intent, set by the webhook when the payment completes.
- status: Where the booking stands: pending (checkout opened, not paid), paid (blocks the calendar), failed, cancelled, refunded. Only paid rows block dates. Valid values: [pending, paid, failed, cancelled, refunded]
- source_site: The site that took the booking (aio-pad).
- metadata: Add-ons chosen, coupon and other checkout detail, as the site writes it.
- created_at: Insert timestamp.
- updated_at: Last change, set by trigger.

### company_os.aio_pad_car_bookings
One row is: one Car & Driver hire booked on aio-pad.com, for one or more consecutive days, with no stay needed.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: aio-pad.com (its own repository), its /car-driver checkout route and Stripe webhook, writing with the service role. Company OS code never writes it. A car added to an apartment stay is an add-on on aio_pad_bookings, not a row here.
Usage: aio-pad.com's car calendar (paid rows block days) and checkout availability check.
Reuse: read it for Car & Driver hires, joined to people for the guest.
Do not: store the guest's name, email or phone here; hard-delete a row; add a second paid hire for an overlapping day (there is one car; the exclusion constraint refuses it).
Columns:
- id: Synthetic primary key.
- person_id: The guest who booked (people.id), found by email or created by the site.
- start_date: First day of the hire.
- end_date: Last day of the hire, inclusive.
- days: Days hired (end_date minus start_date, plus one).
- num_passengers: Passengers, 1 to 4.
- amount_cents: The total charged, in cents (stay or hire plus add-ons); 0 for a comp booking.
- currency: ISO currency of amount_cents, lower case as Stripe writes it (usd).
- stripe_session_id: The Stripe Checkout session that took the payment; null for a comp booking.
- stripe_payment_intent_id: The Stripe payment intent, set by the webhook when the payment completes.
- status: Where the booking stands: pending (checkout opened, not paid), paid (blocks the calendar), failed, cancelled, refunded. Only paid rows block dates. Valid values: [pending, paid, failed, cancelled, refunded]
- source_site: The site that took the booking (aio-pad-car).
- metadata: Checkout detail, as the site writes it.
- created_at: Insert timestamp.
- updated_at: Last change, set by trigger.

### company_os.event_pnl_lines
One row is: one revenue or cost line on one event's P&L.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: event finance entry.
Usage: per-event profitability views.
Evidence: rows 58 · reads 191 · inserts 60 (stamped 28 Aug 2026)

### company_os.token_purchases
One row is: one purchase of human tokens by a client (the token economy's revenue record).
Bucket: transactional · Revenue documents
Tier: 3 support
Status: waiting
Origin: will be written when token packs are sold directly.
Usage: none yet (332 reads against empty).
Evidence: rows 0 · reads 332 · inserts 0 (stamped 28 Aug 2026)

### company_os.affiliate_commissions
One row is: one commission earned by an affiliate on an attributed sale.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: the Stripe webhook on a paid order, and crm after each QuickBooks sync on a paid Edge8 invoice of a referred client, through company_os.record_referral_commission.
Usage: affiliate statements.
Reuse: one commission per invoice, keyed on invoice_id; source_ref is the document number people read and two invoices can share one.
Do not: insert an invoice commission directly; the function also settles work credit and raises the partner's Human Tokens in the same transaction.
Evidence: rows 3 · reads 226 · inserts 4 (stamped 28 Aug 2026)

### company_os.affiliate_payouts
One row is: one payout of accumulated commissions to an affiliate.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: waiting
Origin: company_os.record_referral_commission, when a partner who takes work credit earns a commission (method work_credit); cash payouts are still entered by hand.
Usage: none yet.
Evidence: rows 0 · reads 130 · inserts 0 (stamped 28 Aug 2026)

### company_os.renewals
One row is: one renewal date of one client account — when its current agreement comes up for renewal, and how that renewal went.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: the Renewal card on the Revenue company page (/admin/revenue/companies/[id] and /team/revenue/companies/[id]), through crm's renewal action; audited. One live row per company (partial unique index on company_id where archived_at is null); replacing a renewal archives the old row rather than deleting it.
Usage: the Revenue "Accounts needing attention" screen shows the live renewal beside each account's health and flags any within 60 days.
Reuse: any "when does this client renew" question reads the live row here. The client dates on `companies` say when the relationship started and ends; this says when the next agreement is up, which is a different question.
Do not: add an owner or assignee column; renewals describe the account, never a person. Do not store contract money here; that belongs to deals and invoices.
Columns:
- id: Primary key.
- company_id: The client account, referencing companies.id; deleting the company deletes its renewals.
- renews_on: The day the current agreement comes up for renewal.
- term_months: Length of the agreement being renewed, in months, when known.
- status: Where this renewal stands. Valid values: [upcoming, renewed, churned, lapsed]
- note: Free-text context about the renewal, in a sentence or two.
- archived_at: When the row stopped being the live renewal; rows are never hard-deleted.
- created_at: When the row was written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: rows 0 · reads 0 · inserts 0 (created 25 Sep 2026)

### Transactional · Pipeline activity

### company_os.eight_edges_installs
One row is: one company's copy of the Eight Edges open source system, from the day they got the code to running on their own accounts.
Bucket: transactional · Pipeline activity
Tier: 3 support
Status: active
Origin: the Installs page on Revenue (/admin/revenue/installs and /team/revenue/installs), written by a team member holding crm.pipeline through entities/crm/lib/installs-actions.ts. The contact and company are found or created in the spine first. Workshop and retreat practice sites are never recorded here.
Usage: the Installs page; the nightly Key result sync (entities/org/crons/kr-agent-sync.ts) counts live rows with status installed into the key result "88 installations by Dec 31" through the CRM door's countEightEdgesInstalls.
Reuse: read it for who has the Eight Edges code and who runs it, and through countEightEdgesInstalls for the installs number. A free download is a row with status downloaded; move the same row to installed, never add a second one.
Do not: record a practice site, Edge8's own deployments or demo forks; make a deal for a download (leads are not deals); store a name or email here instead of the people and companies rows; hard-delete a row (archive it).
Columns:
- id: Synthetic primary key.
- company_id: The company that got the code (companies.id).
- person_id: The founder or contact who got it (people.id).
- status: Where it stands: downloaded (they have the code), installed (it runs on their own database and hosting for their own business; counts toward the installs key result), abandoned (dropped). Workshop practice sites are never recorded. Valid values: [downloaded, installed, abandoned]
- downloaded_on: The day they got the code from us.
- installed_on: The day it first ran on their own accounts; required when status is installed.
- source: How they came to it. Valid values: [website, github, workshop, event, referral, outreach, call, other]
- evidence_url: Their running site or repository: the evidence that an install is real.
- notes: Free text from whoever recorded it.
- recorded_by: The team member who recorded it (people.id).
- created_at: Insert timestamp.
- updated_at: Last change, set by the writer.
- archived_at: When it was taken off the list (a duplicate or a mistake); null while live. Archived rather than deleted.
- archived_by: The person who archived it.

### company_os.call_transcripts
One row is: one call or meeting transcript, linked to its meeting or deal context.
Bucket: transactional · Pipeline activity
Tier: 3 support
Status: active
Origin: call recording flows; the meeting_notes fold moved note transcripts here too.
Usage: call review and scorecards (835 reads).
Evidence: rows 38 · reads 835 · inserts 39 (stamped 28 Aug 2026)

### company_os.call_scorecards
One row is: one scored review of one call against the sales rubric.
Bucket: transactional · Pipeline activity
Tier: 3 support
Status: active
Origin: sales coaching flows.
Usage: call quality views (753 reads).
Evidence: rows 6 · reads 753 · inserts 6 (stamped 28 Aug 2026)

### company_os.proposal_drafts
One row is: one proposal the proposal chain drafted from one sales call (company and meeting) — the facts it was drafted from, the sections the client would read, where its run is, and whether it was approved and published.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: Z.10 (Automation Plan R2, 2026-10-09). Written only by entities/crm: the crm tick driver's discovery read inserts one row per due sales meeting (or the Draft a proposal button does), the driver advances it one step per tick (ADR 0015: the run's step lives in the owner's table), and the review actions apply its CRM changes, edit, approve, reject, retry and stop it. Publishing decides through kernel/approvals (subject proposal_publish); the publish itself is claimed once in automation_effects under crm:proposal:<company>:<meeting>, a key the crm-call-to-proposal skill shares.
Usage: the meeting page's Proposal panel and the proposal review page (team and admin Revenue); the public proposal route /proposals/d/<slug>, which serves html only for a published row; the client portal's proposal list through deals.proposal_url; the Z.15 watchdog check.
Reuse: the one record of a proposal drafted from a call. The unique (company_id, meeting_id) is the discovery read's idempotency key, so a second tick over the same meeting opens nothing new.
Do not: store the raw transcript in inputs or anywhere else (inputs holds ids and its hash); serve html for a row that is not published; set deals.proposal_url outside the publish step; create people or companies rows from crm_patch without a person ticking them; publish to library_documents (internal) or public/proposals (needs a PR).
Columns:
- id: Primary key.
- company_id: The client company the proposal is for.
- meeting_id: The sales call the proposal was drafted from; unique with company_id. Set null when the meeting is deleted, which stops a run in flight and keeps a published proposal.
- deal_id: The deal the proposal is attached to, whose proposal_url the publish step sets; null until a deal is chosen or created. Set null when the deal is deleted.
- mode: Whether the run acts. shadow drafts and stops at shadow-done, opening no approval and publishing nothing; live asks for approval and publishes once approved. Set from the routine switch when the run starts. Valid values: [shadow, live]
- step: Where the run is (ADR 0015). gather, extract, draft, ask, publish and record are advanced by the tick driver; ready waits on the Revenue approver's decision; done is published; rejected is closed unpublished; stopped carries its error until a person retries; shadow-done ends a shadow run. Valid values: [gather, extract, draft, ask, ready, publish, record, done, rejected, stopped, shadow-done]
- started_at: The run's epoch, part of every step's tick key; reset when a person retries or drafts again, so a fresh run gets fresh ticks.
- finished_at: When the run reached done, rejected, stopped or shadow-done; null while it runs.
- error: Why the run stopped (the last step's error after its attempts, or the meeting gone); required when step is stopped, cleared on retry.
- inputs: What the gather step read, by reference: the meeting, company, deal and people ids and the transcript's hash; never the transcript itself.
- screen: The input screening result for the transcript (flagged instruction-shaped lines, whether it was cut and at what length), shown on the review page.
- facts: What the extract step read from the call (pains, budget said, timeline, decision makers, next step, normalised product names), each with the transcript line it rests on.
- crm_patch: The CRM changes the extract step proposes (deal fields, lifecycle, contacts matched or new), applied only when a person ticks them.
- crm_applied: Which parts of crm_patch a person applied and when; an applied part is not offered again.
- ai_sections: The proposal sections exactly as the model wrote them, kept so the approver's edit can be learned from.
- sections: The proposal sections the client will read; equal to ai_sections until a person edits them.
- amount_cents: The proposal's total value in the currency's minor unit; never negative.
- currency: Lowercase ISO 4217 code of amount_cents and the line items, as deals keeps it ("usd", "aud").
- line_items: The priced lines the total is made of, each with its amount in minor units.
- slug: The unguessable URL-safe name the published page is served at, /proposals/d/<slug>; unique.
- html: The page the client would read, rendered from the fixed proposal template; served only once the row is published.
- lint: The house-style and price-band findings on the current sections, shown to the approver; never corrected silently.
- version: The content hash of the sections, amount, currency, line items, slug, deal and company that the open approval names; publishing goes ahead only when the approved version equals it.
- published_url: The live URL the publish step set on the deal; set together with published_at, and only with html, version and slug.
- published_at: When the proposal went live in the client's portal; set together with published_url.
- requested_by: The person who pressed Draft a proposal; null when the driver's discovery read started the run.
- created_at: When the row was inserted.
- updated_at: When the row last changed, stamped by the writer.

### Transactional · Marketing execution

### company_os.marketing_campaigns
One row is: one marketing campaign grouping content and email sends.
Bucket: transactional · Marketing & content execution
Tier: 3 support
Status: active
Origin: marketing planning; writer agent run state added 7 Sep 2026 (three columns, no new table: one run per campaign is the campaign's own grain).
Usage: campaign views (1,987 reads); content links via `marketing_content`; the writer-agent cron reads `writer_step` to advance runs.
Reuse: the writer agent's run pointer lives here; each step's execution is a `routine_runs` row, and the change log is the blog asset's `notes`.
Do not: add a writer_runs table; the campaign is the run.
Columns:
- id: Primary key.
- name: Campaign name.
- idea: The approved idea in markdown; the brief the writer works from, including the sources it may quote.
- objective: What the campaign is for; sharpens the brief.
- seo_geo_md: The campaign-level search and generative-engine plan in markdown.
- status: Campaign state. Valid values: [draft, active, paused, done, archived].
- brand_id: FK to brands; whose voice and process the writer follows.
- pillar_id: FK to marketing_pillars.
- starts_on: First publish date; the blog anchors it and the channel posts stagger after it.
- ends_on: Campaign end date.
- created_by: Who created the campaign.
- created_at: Row creation time.
- updated_at: Last modification time.
- writer_step: The writer agent step to run next; null when no run is active, `ready` when a run passed every check and waits to publish, `done` when it published and re-derived the channel assets. Valid values: [draft, edit, seo, exhibits, hero, links, assemble, validate, ready, publish, channels, done].
- writer_started_at: When the current writer run was started from the hub.
- writer_error: Why the current run stopped at `writer_step`; null while advancing, cleared by retry.
- utm_campaign: The utm_campaign value the site forms send back; an inquiry arriving with it is attributed to this campaign. Lowercase slug, unique.
- key_result_id: FK to key_results; the company KPI this campaign's goal moves. Null when the campaign names none.
Evidence: rows 10 · reads 1,987 · inserts 11 (stamped 28 Aug 2026)


### company_os.email_campaigns
One row is: one email campaign (broadcast) definition and send state.
Bucket: transactional · Marketing & content execution
Tier: 3 support
Status: active
Origin: email marketing flows.
Usage: campaign views (2,092 reads).
Columns:
- archived_at: Soft-delete timestamp; an archived broadcast leaves every list and calendar but keeps its recipients and events.
- archived_by: Email of the admin who deleted it.
Evidence: rows 4 · reads 2,092 · inserts 8 (stamped 28 Aug 2026)

### company_os.email_audiences
One row is: one saved email audience, a named set of rules resolved to people whenever a recipient list is built.
Bucket: master · Marketing & content execution
Tier: 3 support
Status: active
Origin: the Audiences page under Revenue → Marketing (since 2026-09-16).
Usage: broadcast and series audience pickers; resolved by entities/campaigns/lib/audiences.ts.
Reuse: any "who should this email reach" question; add a rule kind to `rules` rather than a new table.
Do not: store resolved people here (the rules are re-resolved each build), or use `people.persona` for new audiences.
Columns:
- id: Primary key.
- name: What the audience is called in the broadcast and series pickers.
- rules: The rules as JSON: relationships (team, client, prospect, network), companyIds, tagIds, excludeTagIds. Every non-empty list must match; within a list any value matches. Consent and do-not-contact are applied on top at build and send time.
- created_by: Email of the admin who created it.
- created_at: Row creation time.
- updated_at: Last modification time.
- archived_at: Soft-archive timestamp; null means the audience can be picked.

### company_os.email_series
One row is: one recurring broadcast that opens a draft issue every week for its saved audience.
Bucket: master · Marketing & content execution
Tier: 3 support
Status: active
Origin: the Series page under Revenue → Marketing (since 2026-09-16); issues are opened by the hourly email-series-draft cron.
Usage: the series cron and editor; issues are email_campaigns rows with series_id.
Reuse: any email that repeats on a weekly schedule.
Do not: send from here directly; every issue is an ordinary broadcast that a person approves.
Columns:
- id: Primary key.
- name: Series name; each issue is named after it and its send date.
- audience_id: FK to email_audiences; the audience every issue is built for.
- brand_id: FK to brands; the brand identity each issue sends as.
- subject: Default subject line for a new issue, edited per issue before approval.
- body_template: Markdown body each new issue starts from. Filled when the issue opens: {next_coaching}, {latest_post}, {intro}. Filled per recipient at send: {first_name}, {certification_progress}, {coaching_progress}, {micro_session}.
- from_email: Sender address for issues; falls back to the marketing default when null.
- reply_to: Reply-to address for issues; falls back to the marketing default when null.
- time_zone: IANA zone the draft and send moments are read in, e.g. Australia/Perth.
- draft_weekday: Day the issue draft opens, 0 = Sunday. Valid values: [0, 1, 2, 3, 4, 5, 6].
- draft_hour: Hour (0-23, in time_zone) the issue draft opens.
- send_weekday: Day the issue sends, 0 = Sunday. Valid values: [0, 1, 2, 3, 4, 5, 6].
- send_hour: Hour (0-23, in time_zone) the issue sends once approved.
- batch_size: Emails per send tick for each issue.
- active: Whether the series cron opens new issues; false pauses the series.
- created_by: Email of the admin who created it.
- created_at: Row creation time.
- updated_at: Last modification time.
- archived_at: Soft-archive timestamp; an archived series opens no issues.

### company_os.email_agents
One row is: one personal email agent, the context it may read, its rhythm and the audience it writes to.
Bucket: master · Marketing & content execution
Tier: 3 support
Status: active
Origin: the Personal pages under Revenue → Marketing (since 2026-09-18); nothing else writes it.
Usage: the hourly agent cron (which people are due, which sources to read, which skill to run) and the Personal pages.
Reuse: any email written for one person from their data. A new kind of context is a new source key in `sources`, never a new agent table.
Do not: store the brief here (it is versioned in `email_agent_skills`), or store a per-person "next due" (it is computed from the last sent message plus `cadence_days`).
Columns:
- id: Primary key.
- name: What the agent is called, for example "AIO student check-in".
- brand_id: FK to brands; the identity it sends as.
- audience_id: FK to email_audiences; who it writes to.
- from_email: Sender address; null falls back to the marketing default.
- reply_to: Reply-to address; null falls back to the marketing default.
- sources: JSON list of the source keys the agent may read about a person: learner_progress, coaching, crm, past_emails, tags.
- cadence_days: Days between messages to the same person.
- send_hour: Hour (0-23) to send, read in the person's time zone, falling back to the brand's.
- review_mode: Whether every message waits for a person or a sample releases the rest. Valid values: [hold_all, sample].
- sample_size: Messages per run a person reads before the rest release, when review_mode is sample.
- max_words: Upper bound the validator enforces on the body.
- active: Whether the cron runs it; false pauses the agent.
- created_by: Email of the admin who created it.
- created_at: Row creation time.
- updated_at: Last modification time.
- archived_at: Soft-archive timestamp; an archived agent runs no more.

### company_os.email_agent_skills
One row is: one version of one personal email agent's brief (the skill), so every message records which version wrote it.
Bucket: master · Marketing & content execution
Tier: 3 support
Status: active
Origin: the agent page's skill editor; every save is a new version, nothing is edited in place.
Usage: the agent cron runs the latest version; the queue and the message record cite the version that wrote them.
Reuse: the brief for any per-person writing agent; compare reply rates by version before rewriting.
Do not: edit a row after a message cites it; add a new version instead.
Columns:
- id: Primary key.
- agent_id: FK to email_agents.
- version: 1, 2, 3; unique per agent. The agent runs its latest.
- body_md: The skill as Markdown: goal, voice, structure, rules, example emails.
- note: One line on what changed and why.
- created_by: Email of the admin who wrote it.
- created_at: Row creation time.

### company_os.email_messages
One row is: one email written for one person by one personal email agent, from draft through send.
Bucket: transactional · Marketing & content execution
Tier: 3 support
Status: active
Origin: the agent cron drafts and holds; the queue approves, edits, skips or cancels; the send cron claims, sends and stamps.
Usage: the queue per agent, the send cron (approved rows past send_after), the cadence rule (last sent per person and agent), the Schedule calendar head counts.
Reuse: any per-person email with a draft lifecycle. The send fields (send_after, claimed_at, sent_at, resend_email_id, error) mirror `email_campaign_recipients`, so the one send cron serves both.
Do not: put a broadcast recipient here (that is `email_campaign_recipients`); log the sent email a second time (the `interaction_id` row is the CRM touch).
Columns:
- id: Primary key.
- agent_id: FK to email_agents.
- skill_id: FK to email_agent_skills; the version that wrote it.
- person_id: FK to people.
- routine_run_id: FK to routine_runs; the run that drafted it, so Settings > Agents links straight to its output.
- status: Where the message is. Valid values: [drafted, held, approved, sending, sent, skipped, cancelled].
- hold_reason: Why the validator held it: a fact with no source, a rule broken, over length.
- skip_reason: Why it was not written: no consent, do not contact, emailed within cadence, nothing new to say.
- subject: The email subject.
- body_md: The email body as Markdown.
- facts: JSON list of the gathered facts the writer was given, each dated and sourced, shown beside the draft in review.
- edited_at: Set when a person changed the body before approving.
- approved_by: Email of the admin who released it.
- approved_at: When it was released.
- send_after: Earliest send moment, from the agent's send_hour in the person's zone.
- claimed_at: When a send tick claimed the row, so two ticks never mail the same person.
- sent_at: When Resend accepted the send.
- resend_email_id: Resend's id for the sent email; email_events match on it.
- error: The send error, when the send failed.
- interaction_id: FK to interactions; the CRM touch written on send, so the next run reads what we said.
- created_at: Row creation time.
- updated_at: Last modification time.

### company_os.email_campaign_recipients
One row is: one recipient of one email campaign send.
Bucket: transactional · Marketing & content execution
Tier: 3 support
Status: active
Origin: send runs (61 inserts historically; purged after processing).
Usage: send processing; empty between sends is normal.
Evidence: rows 0 · reads 223 · inserts 61 (stamped 28 Aug 2026)

### company_os.email_events
One row is: one email engagement event (delivery, open, click) from the send provider.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: provider webhooks (10 inserts historically; purged).
Usage: campaign engagement reporting; personal email results by message.
Columns:
- message_id: FK to email_messages; set when the event is about a personal email, beside campaign_id for a broadcast.
Evidence: rows 0 · reads 661 · inserts 10 (stamped 28 Aug 2026)

### company_os.marketing_asset_images
One row is: one image in the marketing image library, keyed to a content entry (`entry_id`).
Bucket: transactional · Marketing & content execution
Tier: 3 support
Status: active
Origin: image generation and upload flows; 69 rows backfilled from single-pointer image_url columns on 28 Aug 2026.
Usage: content image pickers (`lib/admin/marketing-images.ts`).
Columns:
- id: Primary key.
- entry_id: FK to marketing_content; the content entry the image belongs to.
- url: Public URL of the kept image in the `marketing` bucket.
- prompt_used: The exact prompt that produced the image.
- model: The image model that produced it.
- is_selected: The entry's chosen image; one per entry, mirrored onto `marketing_content.image_url`.
- created_by: Who made the version (a person's email or the writer).
- created_at: Row creation time.
- art_url: The image model's art alone, before the colour pass and the words, so a word can be changed and the card re-rendered with no new model call. Null for older versions.
- card: What the renderer drew: brand, layout, format, arrangement, size, logo, the exact words, where the layout was chosen, and the colours before and after the colour pass. Null for older versions.
Evidence: rows 126 · reads 397 · inserts 137 (stamped 28 Aug 2026)

### company_os.marketing_pillars
One row is: one marketing pillar for categorizing content.
Bucket: transactional · Marketing & content execution
Tier: 3 support
Status: hold
Origin: created 22 Aug 2026; one insert, since deleted; heavily queried (11,336 reads) — a feature mid-build.
Usage: marketing surfaces query it on most page views. Re-verdict with the feature owner in September. TODO(owner)
Evidence: rows 0 · reads 11,336 · inserts 1 (stamped 28 Aug 2026)

### Transactional · Delivery & work

### company_os.task_comments
One row is: one comment on one task.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: task detail UI — shipped and working; zero comments ever left (product adoption question, not a schema one).
Usage: task detail reads it on every view (5,032 reads).
Evidence: rows 0 · reads 5,032 · inserts 0 (stamped 28 Aug 2026)

### company_os.task_attachments
One row is: one deliverable on one card — a file in the private card-attachments bucket, or a link — what the card's work produced, other than its PR.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: the card drawer's Deliverables section, through the Boards entity's attachment actions (W.128, W.155), the only writers. A file row is inserted unconfirmed when its upload starts and confirmed only after the server has read the stored object's real size and type; a link row is confirmed when inserted. A daily Boards sweep deletes unconfirmed rows older than a day with their objects (W.157).
Usage: the card drawer lists a card's live, confirmed deliverables; the workboard loader counts them for the paperclip on team boards (W.158). The client portal never reads it.
Reuse: any file or link attached to a card as a deliverable. The card's PR is not one: it stays in tasks.metadata.pr_url. A file attached to a person or a company is `documents`; to an AI program, `program_documents`.
Do not: store a PR here (the drawer offers a pull-request link for the PR field instead), serve a row to the portal, or delete a row a person removed (archive it; the sweep purges the object later). Do not reuse `documents`, whose readers infer the bucket from the row's type and which cannot hold a link.
Columns:
- id: Primary key.
- task_id: The card (company_os.tasks) the deliverable belongs to; the row is deleted with its card.
- kind: Whether the deliverable is a stored file or a link. Valid values: [file, link]
- storage_path: For a file, the object's path in the card-attachments bucket (task/<task id>/<random id>-<name>); unique. Null for a link.
- filename: For a file, the name it was uploaded with, as people see it. Null for a link.
- mime_type: For a file, the MIME type the server read from the stored object on confirm. Null for a link.
- size_bytes: For a file, the stored object's size in bytes as the server read it on confirm. Null for a link.
- width: For an image, its width in pixels, when known. Null otherwise.
- height: For an image, its height in pixels, when known. Null otherwise.
- url: For a link, its address; http or https only. Null for a file.
- title: For a link, the words shown for it; for a file, an optional caption. Null when there is none.
- uploaded_by: The person (company_os.people) who added the deliverable; null when the adder has no person record or that person was removed.
- confirmed_at: When the deliverable became real: a file once the server confirmed the stored object, a link when it was added. Null while an upload is unfinished; unconfirmed rows are never shown.
- created_at: When the row was inserted (for a file, when its upload started).
- archived_at: When the deliverable was removed from the card. Null while it is live; the sweep purges an archived file's object after 30 days.
- archived_by: The person (company_os.people) who removed it; null while it is live.

### company_os.issues
One row is: one tracked issue or bug in internal work.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: work-management flows.
Usage: issue views (249 reads).
Evidence: rows 1 · reads 249 · inserts 5 (stamped 28 Aug 2026)

### company_os.meeting_participants
One row is: one person's participation in one meeting.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: calendar sync and meeting flows.
Usage: meeting detail views (543 reads).
Evidence: rows 16 · reads 543 · inserts 16 (stamped 28 Aug 2026)

### company_os.meeting_associations
One row is: one polymorphic link stating what a meeting is about — (meeting_id, entity_type, entity_id) to a deal, company, project, inquiry, person or training.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: meeting flows; renamed from `meeting_links` 28 Aug 2026 (per-meeting URLs live on `meetings` itself).
Usage: meeting context rendering.
Reuse: new meeting-to-entity relations are `entity_type` values here, not new join tables.
Evidence: rows 12 · reads 351 · inserts 12 (stamped 28 Aug 2026)

### company_os.meeting_action_items
One row is: one action item captured from a meeting.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: meeting note flows: the coaching Zoom ingest (entities/coaching, origin null), and since Z.13 the meeting-to-actions chain (entities/crm, origin meeting-actions), which writes one row per action item a client meeting agreed.
Usage: follow-up views (419 reads); the client meeting page's Actions and follow-up panel; the boards meeting-cards filer, which files the to_file rows as Workboard cards through crm's door and writes the card back through crm's writer.
Reuse: an action item agreed in a meeting. A chain row is keyed by (meeting_id, position), so a retried extract reuses its rows instead of asking the model again.
Do not: set file_state on a row the chain did not write; file a card for a row except through the boards filer, whose once-index on tasks (subject_type meeting_action_item) is what keeps it to one card.
Columns:
- origin: Which flow wrote the row: meeting-actions for the Z.13 chain; null for the coaching ingest and older rows. A row has a file_state exactly when origin is meeting-actions.
- owner_side: Who the meeting said owns the action. Valid values: [edge8, client, unclear]
- owner_name: The owner's name as the meeting said it, matched only against the names the chain supplied to the model; the card's assignee is resolved from it by exact folded name, never fuzzily.
- evidence: The verbatim transcript line the action was taken from; the chain drops an item whose evidence is not in the transcript.
- file_state: Where the chain's row is on its way to a card. to_file waits for the boards filer; filed has its task_id; needs_board waits for a person to pick a board; client is the client's own action, listed in the follow-up and never carded; proposed is a shadow run's item, never filed; dismissed was set aside by a person. Valid values: [proposed, to_file, filed, needs_board, client, dismissed]
- file_note: Why the row was not filed or not assigned as asked (several boards, no board, no board member by that name), in a sentence.
- task_id: The Workboard card the row was filed as; null until filed, and again if the card is deleted.
- shadow_mark: A person's verdict on a shadow run's proposed item, the chain's precision measure before it goes live. Valid values: [useful, not_useful]
Evidence: rows 9 · reads 419 · inserts 9 (stamped 28 Aug 2026)

### company_os.bookings
One row is: one external booking made against an availability block.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: public booking flow.
Usage: scheduling surfaces (1,317 reads).
Evidence: rows 1 · reads 1,317 · inserts 5 (stamped 28 Aug 2026)

### company_os.capacity_commitments
One row is: one block of weekly hours of one capacity role already promised to a client or to internal work, over a date range.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: the Operations -> Capacity screen (entities/org), an admin action; `source` records what prompted it. Nothing writes it automatically yet.
Usage: the capacity forecast and the fit check on /admin/operations/capacity sum it per role per week against capacity_roles.
Reuse: any promise of a role's hours — a won deal, an approved requisition, a work request — is a row here, so the forecast sees it. A commitment counts in every week it overlaps.
Do not: name a person; commitments are by role (house rule). Do not store the deal's value or the client's name here — the company is `company_id`, the money lives on the deal.
Columns:
- id: Primary key.
- role_id: The capacity role whose hours are committed, referencing capacity_roles.id; deleted with the role.
- company_id: The client the hours are for, referencing companies.id; null means internal work.
- hours_per_week: Hours per week of the role this commitment takes. Greater than zero.
- starts_on: The first date the commitment covers.
- ends_on: The last date the commitment covers; null means open-ended. Never before starts_on.
- source: What prompted the commitment. Valid values: [manual, deal, requisition, work_request]
- note: Free-text context, e.g. the deal or the scope it covers.
- archived_at: When the commitment was archived. A non-null value drops it from the forecast; rows are never hard-deleted.
- created_at: Row creation time.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### Transactional · Spend

### company_os.expenses
One row is: one expense mirrored from QuickBooks — QuickBooks is the system of record.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: QBO sync (`source`, `external_id`, `lines` jsonb, `synced_at`). `company_id` is the one exception and is ours: set here, never by the sync.
Usage: spend views; the Revenue hub's delivery-cost and gross-margin figures read `company_id` and `amount_cents` by `incurred_on`'s month.
Reuse: attributing spend to a client belongs in `company_id` on this row, not in a second table beside it.
Do not: write expenses here; enter them in QuickBooks. Do not backfill `company_id` from a category name — every row today is a P&L category summary (`txn_type` 'pnl_summary'), which is the wrong grain for a client.
Columns:
- company_id: The client this expense was incurred for, when it was incurred for one. Ours, not QuickBooks': the sync owns every other column, and this one is set by the per-transaction expense sync once it lands, or by hand in the admin. Null means unattributed, which the Data health tab counts and the margin card reports as unknown cost rather than silently treating as zero.
Evidence: rows 30 · reads 151 · inserts 61 (stamped 28 Aug 2026)

### company_os.pnl_monthly_lines
One row is: one QuickBooks account's amount in one month of one of our companies' Profit and Loss, mirrored from the QuickBooks report on the accrual basis.
Bucket: transactional · Spend
Tier: 3 support
Status: waiting
Origin: the monthly P&L sync, which reads QuickBooks' Profit and Loss report one column per month through the app's own connection (`qbo_connection`) and upserts on (entity, month, external_id). QuickBooks is the system of record; a sync overwrites the months it covers. Nothing else writes it.
Usage: none yet; the finance P&L page and the Revenue hub's cost figures will read it.
Reuse: any company-level figure by month and account: income, cost, margin, net income. Totals are sums over the account tree (`parent_external_id`), never stored.
Do not: store transactions here (that is `expenses` and `invoices`); store an event's P&L here (`event_pnl_lines`); delete rows (the app role has no delete grant; an account that leaves the report is written as zero). The stopgap rollups in `expenses` (`txn_type` 'pnl_summary') are superseded by this table once the readers move.
Columns:
- id: Primary key.
- entity: Which QuickBooks company the line is from, the id of its row in qbo_connection. edge8 is the deployment's own company. Valid values: [edge8, aio]
- month: The first day of the month the amount covers. Unique with entity and external_id; a sync overwrites it.
- section: The part of the statement the account sits in, as QuickBooks groups it. Valid values: [income, cogs, expense, other_income, other_expense]
- source: The system the line is mirrored from; QuickBooks is the system of record.
- external_id: The QuickBooks account id. Stable when an account is renamed, so a rename updates account_name on the next sync.
- parent_external_id: The QuickBooks account id of the parent account when this is a sub-account (Staffing Contractor VN under Contract Labor Costs); null for a top-level account.
- account_name: The account name as the report shows it at the last sync.
- position: The account's row order in the report, so the statement reads in the order QuickBooks prints it.
- amount_cents: The account's own amount for the month in cents, without its sub-accounts. Zero when the account had no activity or dropped out of the report.
- currency: The QuickBooks company's home currency.
- synced_at: When the sync last wrote this row.

### company_os.contractor_payments
One row is: one monthly payment decision for a contractor (hours, amount, status).
Bucket: transactional · Spend
Tier: 3 support
Status: waiting
Origin: will be written by the contractor payment flow.
Usage: none yet.
Evidence: rows 0 · reads 159 · inserts 0 (stamped 28 Aug 2026)

### company_os.contractor_work_requests
One row is: one request for contractor work with scope and rate.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: contractor management flows.
Usage: contractor admin (703 reads).
Evidence: rows 3 · reads 703 · inserts 3 (stamped 28 Aug 2026)

### company_os.contractor_work_events
One row is: one event in a contractor work request's lifecycle.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: contractor management flows.
Usage: request timelines.
Evidence: rows 7 · reads 118 · inserts 7 (stamped 28 Aug 2026)

### company_os.equipment_assignments
One row is: one assignment of one asset to one person for a period.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: ops flows.
Usage: asset views (305 reads).
Evidence: rows 35 · reads 305 · inserts 44 (stamped 28 Aug 2026)

### company_os.equipment_requests
One row is: one request for equipment by a team member.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: team requests.
Usage: ops queue (289 reads).
Evidence: rows 2 · reads 289 · inserts 2 (stamped 28 Aug 2026)

### Transactional · People operations

### company_os.approvals
One row is: one request for somebody's decision and its outcome — a leave request, a contractor estimate or submitted work, an assistant action — whatever flow raised it.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the approvals primitive (kernel/approvals/requests.ts, S.5), called by each flow: time off when an employee requests leave, contractor requests when an estimate or work is submitted, the admin assistant when a privileged action is approved or declined. Nothing else writes it.
Usage: "Waiting on you" on the admin home and /team/approvals read pending rows by approver; every decision leaves its row, so the table is also the one record of who was asked and who answered.
Reuse: any new flow that needs someone's approval adds a subject type in kernel/approvals/vocabulary.ts and calls the primitive, rather than a fourth request/decide implementation.
Do not: treat it as the flow's own state (the leave row's status and the work request's lifecycle stay the truth about those), or write it from anywhere but kernel/approvals/requests.ts.
Columns:
- id: Primary key.
- subject_type: What is being approved: a word from kernel/approvals/vocabulary.ts (time_off, contractor_estimate, contractor_work, assistant_action). Vocabulary in code, not a check constraint, so a new flow needs no migration.
- subject_id: The thing being approved within its type: the leave row's id, the work request's id, the assistant's tool-call id. Text, because not every subject is a row.
- requested_by: The person who asked, referencing people.id, when the flow knows them.
- approver_person_id: The person who must decide, as the flow resolved it, referencing people.id. Null with approver_permission null means any admin.
- approver_permission: The permission whose holders may decide ("reimbursements.check"), when the request waits on a role rather than a person; null for a request addressed to a person or to any admin.
- state: Where the request stands. Valid values: [pending, approved, rejected, cancelled]
- decided_by: The person who decided or withdrew it, referencing people.id, when known.
- decided_at: When it was decided or withdrawn.
- reason: The decider's note, when the flow asks for one.
- metadata: The line the lists show (`label`) and any flow detail worth keeping with the decision.
- created_at: When the request was raised.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.agreements
One row is: one agreement Edge8 and one other party sign electronically — a client's contract on a deal, an employee's or contractor's contract, or a vendor's.
Bucket: transactional · Revenue documents
Tier: 3 support
Status: active
Origin: E-signature (crm entity, AG.1, 2026-10-12): an admin uploads the file and prepares the agreement on the deal, the team member's record or the vendor. The client agreement prepared before this table existed was copied in by 20261012090000_agreements from the header its signature approval carried.
Usage: the deal page's agreement card, the Client Portal's signing page, and the signing pages for team members and vendors that follow it.
Reuse: any document Edge8 and someone else both sign. The two signatures stay approvals rows (agreement_edge8_signature, agreement_client_signature) on this row's id, and the status is derived from them, never stored here.
Do not: store a status column (it would disagree with the approvals); put a signer's name or email here (they are on people); give a non-client agreement a fee (the check refuses it); keep the signed text anywhere but the stored file the sha256 pins.
Columns:
- id: Primary key. For a client agreement it is also the id of its file's program_documents row, and the subject_id of its two signature approvals.
- type: Who the other party is, which decides the link the row carries and where they sign. Valid values: [client, employee, contractor, vendor]
- title: What the agreement is called, as both parties see it in emails and on the signed copy.
- company_id: The client company (companies); set on client agreements only.
- deal_id: The deal the agreement closes (deals); set on client agreements only.
- team_member_id: The employment or contract the agreement is for (team_members); set on employee and contractor agreements only.
- vendor_id: The vendor (vendors); set on vendor agreements only.
- signer_person_id: The person (people) who signs for the other party; only they can sign it.
- signer_title: The signer's title as the agreement names it, such as Director; they confirm or correct it when they sign.
- filename: The uploaded file's name.
- storage_path: Where the file is in the private program-documents storage bucket.
- content_type: The file's format, which decides how the signing page shows it. Valid values: [text/markdown, application/pdf]
- sha256: The sha256 of the stored file, in lowercase hex. Both signatures pin it, and it is checked again at each one, so nobody signs text that changed.
- size_bytes: The file's size in bytes.
- fee_amount_cents: The invoice raised in QuickBooks when the client signs, in the minor unit of fee_currency; client agreements only.
- fee_currency: The fee's ISO 4217 currency code, lowercase; client agreements only.
- fee_description: The invoice line's description; client agreements only.
- prepared_by: The person (people) who uploaded and prepared the agreement.
- created_at: When the agreement was prepared.
- updated_at: When the row last changed.
- archived_at: When the agreement was archived; its signatures and signed copy are kept.
- archived_by: The person (people) who archived it.
Evidence: <generated line>

### company_os.reimbursement_claims
One row is: one claim — a team member's request to be paid back for money they spent on Edge8's behalf, moving as one thing through checking, approval and payment.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity's claim-lifecycle module (entities/reimbursements), the only writer: the owner's moves (create, submit, withdraw, resubmit, delete a never-submitted draft), the checker's and the approver's decisions, the payment-run cron and the payer's moves. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: My claims, the To check and To approve queues, the payment run, the month-end export and a trip's cost, all inside the Reimbursements entity.
Reuse: any request to be paid back for a personal outlay on company business. A paid claim becomes an expense in the books, which is QuickBooks' `expenses` mirror, not this table.
Do not: call it an expense, write it from outside entities/reimbursements, delete a claim that was ever submitted (a trigger refuses it; receipts are kept 10 years), or copy bank details onto it (they live on people_sensitive).
Columns:
- id: Primary key.
- person_id: The person who claims and is paid back (company_os.people); their bank details are on people_sensitive.
- team_member_id: The employment (company_os.team_members) the claim was made under, so a claim stays attributable after the person leaves.
- title: The claim's name as its owner wrote it ("Australia trip – taxis").
- trip_event_id: The trip the claim belongs to, an events row; null when it names none.
- status: Where the claim stands; changed only by the claim-lifecycle module. Valid values: [draft, submitted, checked, sent_back, rejected, approved, settled, in_run, paid]
- advance_id: The advance (reimbursement_advances) this claim settles; null for an ordinary claim. A composite key makes it the same person's, and a unique index allows one per advance.
- submitted_at: When the claim was last submitted; null while it was never submitted. A never-submitted draft is the only claim that may be deleted.
- checked_at: When a checker confirmed it.
- checked_by: The person (company_os.people) who checked it.
- approved_at: When it was approved; the payment run's cut-off is read against this.
- approved_by: The person (company_os.people) who approved it.
- approved_total_vnd: The approved items' total in whole VND, frozen at approval; the payment run reads it and never recomputes it.
- in_run_at: When a payment run took the claim.
- paid_at: When the payment covering it was recorded.
- payment_run_id: The payment run (reimbursement_payment_runs) that took the claim; null until then.
- payment_id: The reimbursement payment (reimbursement_payments) that paid it; null until then.
- metadata: Flow detail worth keeping with the claim that has no column of its own.
- created_at: When the claim was started.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.reimbursement_claim_items
One row is: one claim item — one receipt inside a claim: what was bought, where, when, from whom, its category, the amount in its original currency, and its value in VND.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity only: the owner adds and edits items while the claim is a draft or sent back; the AI receipt reading fills ai_reading and ai_flags; a checker declines an item.
Usage: the claim screens, the checker's line-by-line view, the approved total, the month-end export.
Reuse: every receipt of a claim, whatever its currency or country.
Do not: store a rate anywhere but on the item (the rate is a stored fact per item, so a later rates change moves no claim), or delete an item of a claim that was ever submitted (a trigger refuses it; mark it removed instead).
Columns:
- id: Primary key.
- claim_id: The claim (reimbursement_claims) the item belongs to; deleted with a deletable draft.
- position: The item's order within its claim.
- description: What was bought, as the owner wrote it; required when the category is other.
- seller: Who sold it, as the owner or the AI reading wrote it.
- bought_on: The date of the purchase, which the VND rate is read for.
- category: The item's category. Valid values: [transport, flights, accommodation, meals_travel, client_entertainment, software, equipment, training_events, other]
- bought_in_vietnam: Whether the item was bought in Vietnam, which requires a red invoice; the app defaults it to true for VND.
- paid_how: How the receipt was paid: transfer, card or cash, as its owner says. Null when nobody has said, which includes every item from before this column.
- amount_cents: The amount paid in the item's currency, in minor units (whole dong for VND, a zero-decimal currency).
- currency: The currency it was paid in, lowercase ISO 4217 ("vnd", "aud").
- amount_vnd: The item's value in whole VND; null while no rate is known.
- fx_rate: VND per one unit of the currency that amount_vnd was computed with; 1 for VND.
- fx_source: Where the rate came from. Valid values: [none, techcombank, vietcombank, manual, card]
- fx_as_of: The date the rate is for.
- charged_vnd: What the owner's card actually charged in VND, when they entered it; it wins over the rate.
- lost_receipt_note: The owner's written explanation for having no receipt: one lost abroad, or a bank transfer that stands on its own as the proof. The app allows it in Vietnam only on such a transfer.
- notes: Anything the owner wants the checker to know that the other fields do not say, in their own words. Optional; null when they wrote nothing, which includes every item from before this column.
- typed_by_hand: Whether the owner filled the item in on the form rather than dropping a file to be read, so Edit opens the whole form even when a file is attached. False on every item from before this column.
- ai_reading: The AI receipt reading's structured output (amount, currency, date, seller, category, red-invoice buyer and tax code); a suggestion, never a decision.
- ai_flags: Warnings for the checker. Valid values: [buyer_not_organisation, buyer_tax_code_differs, unreadable, possible_duplicate, older_than_90_days, not_a_red_invoice]
- duplicate_of_item_id: The earlier item (reimbursement_claim_items) this one looks like a duplicate of, when flagged.
- declined_at: When a checker or the approver declined this item; it stays on the claim and leaves the approved total.
- declined_by: The person (company_os.people) who declined it.
- decline_reason: Why it was declined.
- removed_at: When the owner took this item off a claim that had already been submitted; it stays on the claim, out of every total, because nothing ever submitted is deleted. Null while it counts.
- removed_by: The person (company_os.people) who took the item off.
- remove_reason: Why the owner took it off, in their words.
- rebill: Whether the item is to be rebilled to a client; a tag for filtering and the export, nothing more.
- rebill_company_id: The client (company_os.companies) to rebill, when rebill is set.
- created_at: When the item was added.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.reimbursement_files
One row is: one stored document — a receipt or red invoice on a claim item, or a bank receipt on a reimbursement payment — in the private reimbursement-receipts bucket.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity's upload actions, the only writer: a row is inserted unconfirmed when its upload starts and confirmed only after the server has read the stored object (a red invoice must be a PDF); a daily sweep removes unconfirmed rows older than a day with their objects.
Usage: the claim screens and the checker's view (through 60-second signed URLs), the paid email's link, the month-end export.
Reuse: any document attached to a claim item or a reimbursement payment.
Do not: serve an object without the app's permission check, keep a bank receipt anywhere else, or delete a file of a claim that was ever submitted, or any bank receipt (a trigger refuses it; documents are kept 10 years; mark it replaced instead).
Columns:
- id: Primary key.
- kind: What the document is. Valid values: [receipt, red_invoice, bank_receipt, bank_deduction]
- claim_item_id: The claim item (reimbursement_claim_items) a receipt or red invoice belongs to; null for a bank receipt.
- payment_id: The reimbursement payment (reimbursement_payments) a bank receipt belongs to; null otherwise.
- storage_path: The object's path in the reimbursement-receipts bucket; unique.
- filename: The name it was uploaded with, as people see it.
- mime_type: The MIME type the server read from the stored object on confirm.
- size_bytes: The stored object's size in bytes as the server read it on confirm.
- sha256: The object's SHA-256, for duplicate detection.
- page_count: For a PDF, its number of pages, when known.
- uploaded_by: The person (company_os.people) who uploaded it.
- confirmed_at: When the server confirmed the stored object; null while an upload is unfinished, and such rows are never shown.
- replaced_at: When the owner set this receipt or red invoice aside in favour of another on a claim that had already been submitted; it stays, shown as replaced, because nothing ever submitted is deleted. Null while it is current.
- replaced_by: The person (company_os.people) who set it aside.
- created_at: When the row was inserted, which is when its upload started.
Evidence: <generated line>

### company_os.reimbursement_claim_events
One row is: one transition of one claim — submitted, withdrawn, checked, sent back, rejected, approved, taken into a run, paid or returned to approved — with who did it and why.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the claim-lifecycle module, in the same step as the transition it records. Append-only: a trigger refuses any update, and any delete except the cascade of a deletable draft.
Usage: a claim's history on its screens; the record of who checked and who approved.
Reuse: the complete history of a claim. Who was asked to decide, and what is waiting on whom, is company_os.approvals.
Do not: edit or delete a row, or treat it as the claim's state (reimbursement_claims.status is the state; this table is why).
Columns:
- id: Primary key.
- claim_id: The claim (reimbursement_claims) that moved.
- from_status: The status it left; null for a claim's first event. Valid values: [draft, submitted, checked, sent_back, rejected, approved, settled, in_run, paid]
- to_status: The status it reached. Valid values: [draft, submitted, checked, sent_back, rejected, approved, settled, in_run, paid]
- actor_person_id: The person (company_os.people) who moved it; null for the payment-run cron.
- reason: The reason given when the move needs one (sent back, rejected, returned to approved).
- declined_item_ids: The items declined in this decision, if any.
- metadata: Detail of the move: the approved total at approval, the run, the payment.
- created_at: When the move happened.
Evidence: <generated line>

### company_os.reimbursement_payment_runs
One row is: one payment run — the list of everyone to pay back, built at 08:00 Vietnam time on the 1st or the 15th from the claims approved before its cut-off.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity's payment-run builder, called by its cron and by the payer's "Build the run for a date" action; run_date is unique, so building twice is harmless.
Usage: Finance's payment run screens, the run-built and run-paid notices, the month-end export.
Reuse: the twice-monthly reimbursement run. Payroll runs are payroll_runs_sensitive.
Do not: put bank details on it (they are read live from people_sensitive while paying), or build a run with no claims (there is none and no notice).
Columns:
- id: Primary key.
- run_date: The day the run is for, the 1st or the 15th; unique, the idempotency key.
- cutoff_at: 00:00 Asia/Ho_Chi_Minh on run_date; claims approved before it are in the run.
- built_at: When the run was built.
- status: Where the run stands. Valid values: [open, paid]
- claims_count: How many claims the run took.
- people_count: How many people it pays.
- total_vnd: What it pays in total, in whole VND.
- notified_at: When the run-built notice went to accounting@ and the Lark Operations chat; null until then.
- paid_at: When the last payment in it was recorded.
- created_at: When the row was inserted.
Evidence: <generated line>

### company_os.reimbursement_payments
One row is: one reimbursement payment — one bank transfer that pays one person for their claims in one run, recorded with the bank's receipt and the VND actually sent.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the payment-run builder creates one per person (to_pay); the payer records it paid, one at a time, with that person's bank receipt.
Usage: Finance's run screen, the paid email, the month-end export.
Reuse: any transfer paying back approved claims.
Do not: store a full account number (only the bank name and last four digits, as a masked snapshot), or mark it paid without a bank receipt.
Columns:
- id: Primary key.
- run_id: The payment run (reimbursement_payment_runs) it belongs to.
- person_id: The person (company_os.people) it pays.
- amount_vnd: What is owed: the sum of that person's claims' approved_total_vnd in the run, whole VND.
- paid_vnd: The VND actually sent, as Finance entered it from the bank receipt.
- status: Where it stands. Valid values: [to_pay, paid]
- paid_at: When it was recorded paid.
- paid_by: The person (company_os.people) who recorded it.
- bank_receipt_file_id: The bank's receipt for the transfer (reimbursement_files).
- bank_name_snapshot: The bank paid into, as it was when paid.
- bank_account_last4: The last four digits of the account paid into, as it was when paid.
- created_at: When the row was inserted.
Evidence: <generated line>

### company_os.reimbursement_advances
One row is: one advance (tạm ứng, account 141) — money the company sends a person before a purchase or trip, closed later by a settlement claim or a return.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity's advance-lifecycle module, the only writer: the owner's request, Dave's decision, the accountant's payout, the settlement's close and the returns. A never-submitted draft is the only advance that may be deleted (a trigger refuses the rest; records are kept 10 years).
Usage: the owner's card on My Claims and the advance's page, Dave's decision panel, Finance's Advances queue, the reminders cron, the account 141 export and forms 03-TT and 04-TT.
Reuse: any money sent to a person before they spend it on company business. Money they spent first is reimbursement_claims.
Do not: call it a claim, write it from outside entities/reimbursements, store settling or overdue (both are derived), create a test advance in production, or change its amount after Dave has seen it (send it back instead).
Columns:
- id: Primary key.
- ref_no: The advance's number, shown as ADV-0001 and used in the transfer reference.
- person_id: The person who asks and holds the money (company_os.people); their bank details are on people_sensitive.
- team_member_id: The employment (company_os.team_members) the advance was asked under, so it stays attributable after the person leaves and Finance can book an employee and a contractor correctly.
- purpose: What the money is for, as the owner wrote it.
- trip_event_id: The trip or event it belongs to, an events row; null when it names none.
- amount_vnd: The amount asked, approved and paid out, in whole VND; frozen once it leaves draft and sent back.
- spend_ends_on: The purchase date or the trip's last day.
- settle_by: The settlement deadline, set at payout: 10 working days after the later of spend_ends_on and the payout's Vietnam date.
- status: Where the advance stands; changed only by the advance-lifecycle module. Valid values: [draft, submitted, sent_back, rejected, cancelled, approved, paid_out, to_return, settled]
- submitted_at: When it was last submitted; null while it was never submitted. A never-submitted draft is the only advance that may be deleted.
- decided_at: When the approver last approved it, sent it back or rejected it.
- decided_by: The person (company_os.people) who made that decision.
- paid_out_at: When the accountant recorded the transfer.
- settled_at: When nothing remained outstanding either way.
- spent_vnd: The settlement's kept receipts in whole VND, frozen at close; 0 when the owner spent none of it.
- balance_vnd: spent_vnd less amount_vnd, frozen at close: above zero the company owes the difference, below zero the person owes it.
- settled_claim_id: The settlement claim (reimbursement_claims) that closed it; null when the owner returned it unspent.
- reminded_at: When the reminder before settle_by was claimed by the cron, so it is sent once.
- overdue_told_at: When the overdue notice was claimed by the cron, so it is sent once.
- metadata: Flow detail worth keeping with the advance that has no column of its own.
- created_at: When the advance was started.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.reimbursement_advance_files
One row is: one stored document behind an advance — the quote or estimate behind its request, or the bank's receipt for one of its transfers — in the private reimbursement-receipts bucket.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity's advance-files module, the only writer: a row is inserted unconfirmed when its upload starts and confirmed only after the server has read the stored object.
Usage: the advance's page, Dave's decision panel and Finance's panels (through short-lived signed URLs), and the forms.
Reuse: any document attached to an advance or a transfer on its ledger. A receipt for what the money bought belongs on the settlement claim's items, in reimbursement_files.
Do not: serve an object without the app's permission check, delete a bank receipt, or delete evidence of an advance that was ever submitted (triggers refuse both; mark it replaced).
Columns:
- id: Primary key.
- advance_id: The advance (reimbursement_advances) the document belongs to; deleted with a deletable draft.
- kind: What the document is. Valid values: [evidence, bank_receipt]
- storage_path: The object's path in the reimbursement-receipts bucket; unique.
- filename: The name it was uploaded with, as people see it.
- mime_type: The MIME type the server read from the stored object on confirm.
- size_bytes: The stored object's size in bytes as the server read it on confirm.
- sha256: The object's SHA-256.
- uploaded_by: The person (company_os.people) who uploaded it.
- confirmed_at: When the server confirmed the stored object; null while an upload is unfinished, and such rows are never shown.
- replaced_at: When the owner set this evidence aside in favour of another on an advance that had already been submitted; it stays on the advance.
- replaced_by: The person (company_os.people) who set it aside.
- created_at: When the row was inserted, which is when its upload started.
Evidence: <generated line>

### company_os.reimbursement_advance_transfers
One row is: one bank transfer on an advance's ledger — the company's one payout to the person, or one return from them.
Bucket: transactional · Spend
Tier: 3 support
Status: active
Origin: the Reimbursements entity's advance-ledger module, the only writer, recorded by the accountant from the bank. Append-only: a trigger refuses any update or delete, and another refuses a payout that is not exactly the approved amount and a return above what is still owed.
Usage: the advance's page, Finance's panels, the account 141 export and form 04-TT. What a person still owes is the advance's balance less the returns here.
Reuse: every movement of advance money. A payment run's transfer is reimbursement_payments, including the difference a settlement claim pays back.
Do not: edit or delete a row, record a transfer the bank does not show, or copy a full account number onto it.
Columns:
- id: Primary key.
- advance_id: The advance (reimbursement_advances) the money belongs to.
- direction: Which way the money went: out is the payout (one per advance), in is a return. Valid values: [out, in]
- amount_vnd: The amount transferred, in whole VND.
- transferred_on: The date the bank shows for the transfer.
- request_key: The recording form's own key, unique per advance, so a double click or a retry records one transfer.
- recorded_by: The person (company_os.people) who recorded it.
- recorded_at: When it was recorded.
- bank_name_snapshot: The bank the money went to or came from, as it was then.
- bank_account_last4: The last four digits of that account, as it was then.
- bank_receipt_file_id: The bank's receipt (reimbursement_advance_files) for the transfer; required on a payout, optional on a return.
Evidence: <generated line>

### company_os.reimbursement_advance_events
One row is: one move of one advance — asked, withdrawn, cancelled, approved, sent back, rejected, paid out, closed, returned unspent or a return confirmed — with who did it and why.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the advance-lifecycle module, in the same step as the move it records. Append-only: a trigger refuses any update, and any delete except the cascade of a deletable draft.
Usage: an advance's history on its screens; the record of who asked, who approved and who paid.
Reuse: the complete history of an advance. Who was asked to decide, and what is waiting on whom, is company_os.approvals.
Do not: edit or delete a row, or treat it as the advance's state (reimbursement_advances.status is the state; this table is why).
Columns:
- id: Primary key.
- advance_id: The advance (reimbursement_advances) that moved.
- move: What happened. Valid values: [create, submit, withdraw, cancel, approve, send_back, reject, pay_out, close, return_unspent, confirm_return, reinstate]
- from_status: The status it left; null for an advance's first event. Valid values: [draft, submitted, sent_back, rejected, cancelled, approved, paid_out, to_return, settled]
- to_status: The status it reached; the same as from_status for a return that leaves money still owed. Valid values: [draft, submitted, sent_back, rejected, cancelled, approved, paid_out, to_return, settled]
- actor_person_id: The person (company_os.people) who moved it.
- reason: The reason given when the move needs one (sent back, rejected, cancelled once approved).
- metadata: Detail of the move: the transfer, the settlement claim, the frozen figures.
- created_at: When the move happened.
Evidence: <generated line>

### company_os.reimbursement_fx_rates
One row is: one day's selling rate of one currency in VND from one source, used to value claim items bought abroad.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: the Reimbursements entity's rate lookups (Techcombank's selling transfer rate first, Vietcombank's for a currency or a day Techcombank cannot answer; each answer kept as it is fetched, and by the daily 07:30 cron) and a checker's manual entry.
Usage: valuing a claim item in VND on its purchase date; the item keeps the rate it was valued at.
Reuse: historical VND rates by date. Today's USD reporting rate is company_os.fx_rates.
Do not: use it for USD reporting, or edit a rate an item already used (items store their own rate).
Columns:
- rate_date: The day the rate is for.
- currency: The currency, lowercase ISO 4217.
- source: Who published the rate. Valid values: [techcombank, vietcombank, manual]
- rate_vnd: VND per one unit of the currency (the bank's selling rate).
- fetched_at: When the rate was fetched or entered.
- entered_by: The person (company_os.people) who entered a manual rate; null for a fetched one.
Evidence: <generated line>

### company_os.training_types
One row is: one kind of training an organisation runs — a class, an online course, a scrim — chosen when a training is scheduled or logged.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: seeded by 20261011180000_training_schema with Edge8's six; an admin adds, renames and retires types in Settings (the training entity, TR.2).
Usage: the type pickers on My Training and the organiser's scheduling form; the programme read groups by type (TR.7).
Reuse: any training-like occurrence that needs a kind. A client deployment adds its own types (GAM: scrims, coach analysis); do not hard-code a list in code.
Do not: delete a type that trainings use (retire it); store a type name on a training instead of its id.
Columns:
- id: Primary key.
- name: What the type is called, as members see it; unique among live types, case-insensitive.
- sort_order: Where the type sits in pickers, lowest first.
- created_at: When the type was added.
- created_by: The person (company_os.people) who added it; null for a seeded type.
- archived_at: When the type was retired; its trainings keep it, new ones cannot choose it.
- archived_by: The person (company_os.people) who retired it.
Evidence: <generated line>

### company_os.academy_courses
One row is: one course of the Academy that was made or changed through its connector — what learners see (published) beside the change that is waiting (draft), each a whole course as one document.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Academy entity's connector tools (entities/academy), the only writer: a draft is checked against the course rules before it is saved, and publishing copies it over what learners see. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: the Academy's course pages, inside the Academy entity. A course written in the app's own code has a row only once it is changed through the connector.
Reuse: any course a person works through by themselves, in steps. A class, session or sitting with a date and attendance is a trainings row instead.
Do not: write a course without the entity's schema, write over a row without checking that version and draft_at are still as they were read, keep a learner's progress or answers here, or put anything about a customer or a member of staff in a course.
Columns:
- slug: Primary key; the course's address, lower case words joined by dashes. Never changed once the course exists.
- published: The course as learners see it, in the shape the Academy's schema defines; null until it is first published.
- version: How many times it was published through the connector; 0 until the first time.
- published_at: When it was last published.
- published_by: FK to people; who published it last.
- draft: The waiting change, a whole course in the same shape; null when none is waiting. Learners never see it.
- draft_at: When the draft was last saved; null when none is waiting.
- draft_by: FK to people; who saved the draft last.
- created_at: When the row was first written.
Evidence: <generated line>

### company_os.trainings
One row is: one training occurrence — one class, scrim, sharing session, conference day or course sitting — scheduled by an organiser or logged by a member for themselves.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: an organiser scheduling a training for people, or a member logging their own (TR.2); training plans publish occurrences here from TR.5.
Usage: My Training's Cool-down tray and log, the organiser's schedule, and the programme read (TR.7).
Reuse: anything a person did to get better at their work, one occurrence per row. A recurring series is a training plan that produces rows here.
Do not: use it for events (company_os.events) or coaching 1-1s (company_os.coaching_one_on_ones); training is separate from both. Never hard-delete; cancel before it starts.
Columns:
- id: Primary key.
- type_id: The kind of training (training_types).
- title: What the training is called, as its attendees see it.
- notes: The organiser's notes for attendees; editable after the training starts, unlike its time and people.
- starts_at: When it starts. Once passed, only the title and notes may change.
- ends_at: When it ends; the review window counts from here.
- organiser_id: The person (company_os.people) who put it on the record: the organiser, or the member who logged it.
- self_logged: True when a member logged it for themselves; such a training has the member as its organiser and only attendee.
- created_at: When the row was inserted.
- updated_at: When the row last changed.
- cancelled_at: When the organiser cancelled it, before it started; a cancelled training asks nobody for their word.
- cancelled_by: The person (company_os.people) who cancelled it.
- plan_id: The plan (training_plans) this occurrence was published from; null for a single training or one a member logged for themselves.
- plan_state: Where the session plan stands (English Program PR 3): none until the prep routine or the organiser writes blocks, drafted once Claude has, checked once the organiser has read it. Valid values: [none, drafted, checked]
- plan_reasoning: Claude's one line on why it chose these blocks, for the organiser; null when the organiser wrote the plan by hand.
- materials: Links the organiser attached for the session, shown to its learners: an array of {label, url}. Empty when none.
- recap: The recap Claude drafted from the transcript (English Program PR 7): {covered, learners: [{person_id, md}], homework_suggestion}, each learner's line addressed to that learner and shown to them alone; null until drafted.
- recap_state: Where the recap stands: none, drafted (waiting for the organiser), published (the learners can see it). Valid values: [none, drafted, published]
- recap_published_at: When the organiser published the recap.
- recap_published_by: The person (company_os.people) who published it.
Evidence: <generated line>

### company_os.training_attendance
One row is: one person on one training, with that person's own word on whether they went. Never read about one person for someone else (ADR 0016).
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the organiser puts people on a training, and each member answers for themselves (attended or skipped, an optional reason). On a taught session (English Program PR 6) the transcript seeds the row as attended or absent with source transcript, and the member or the organiser may correct it; a correction wins and stays.
Usage: the member's own My Training; counted only inside the programme read, under its three-person minimum (TR.7).
Reuse: who was on a training and whether they say they went. Reviews hang off an attended row from TR.3.
Do not: show one person's attendance to a manager, coach or admin (ADR 0016); let anyone but the member set status; hard-delete a row (mark it removed).
Columns:
- id: Primary key.
- training_id: The training (trainings).
- person_id: The person (company_os.people) on it.
- status: The member's word: pending until they answer, or, on a taught session, what the transcript said (absent when it did not hear them) until they or the organiser correct it. Valid values: [pending, attended, skipped, absent]
- skip_reason: Why they skipped, if they chose to say; only on a skip. Valid values: [clashed, unwell, needed_rest, other]
- answered_at: When the member answered; null while pending.
- created_at: When the person was put on the training.
- updated_at: When the row last changed.
- removed_at: When the organiser took the person off, before the training started; never deleted.
- removed_by: The person (company_os.people) who took them off.
- source: Who set the status: member (their own word, the default), transcript (the session's recording said who spoke), organiser (the teacher corrected it). An override by the member or the organiser is never overwritten by a later transcript (ADR 0016, amended for taught sessions). Valid values: [member, transcript, organiser]
Evidence: <generated line>

### company_os.training_reviews
One row is: one member's ten-second review of one training they said they attended — stars, the load they felt, feeling tags and an optional note. Never read about one person for someone else (ADR 0016).
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the member reviews a training on My Training's Cool-down tray after saying they went (TR.3). Editable or removable for seven days from the training's end (from when it was logged, for one the member logged after it ended), final after; the window is held by the entity's code. The foreign key onto training_attendance (id, status) holds the rest: a review exists only on an attended row, and the row cannot change to skipped until the review is removed.
Usage: the member's own My Training; counted only inside the programme read, under its three-person minimum (TR.7), and in the member's own personal read (TR.10).
Reuse: how one attended training landed for the person who took it. One row per attendance row.
Do not: show one person's review to a manager, coach, organiser or admin, or put a name on a note the member did not sign or after they have left (ADR 0016); let anyone but the member write it; reuse the survey tables for this (a review is a fixed core, not a survey). Removing a review deletes the row, a deliberate exception to soft delete (decided 2026-10-12): "remove my review" means it is gone.
Columns:
- id: Primary key.
- attendance_id: The member's attendance row (training_attendance) the review is about; one review per row.
- attendance_status: Always attended: half of the foreign key onto training_attendance (id, status), so a review exists only on an attended row and that row cannot change to skipped while the review stands.
- stars: How useful the training was, 1 to 5. Giving the stars is what saves a review.
- load: How much the training asked of the member, as they felt it; null when they did not say. Valid values: [too_little, about_right, too_much]
- tags: How it felt, any of a fixed set, none twice; empty when they picked none. Valid values: [useful, energising, clear, fun, too_fast, confusing, boring, hard]
- note: An optional note for whoever runs the training; shown without a name unless signed, and without one once the member has left, signed or not.
- signed: True when the member chose to put their name on the note; only possible with a note. The name is dropped from what anyone sees once the member leaves (TR.11).
- created_at: When the review was first saved.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.training_plans
One row is: one series of trainings an organiser runs on a rhythm — an English class on Tuesdays and Thursdays, a weekly 1-1, a scrim block — published as trainings up to a date, with the programme philosophy its prep drafts and recaps read.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: an organiser creates a plan, sets its roster and publishes it up to a date (TR.5, English Program PR 1); publishing writes one trainings row per occurrence with plan_id set and one training_attendance row per roster member. Nothing but the organiser extends published_until. The philosophy is seeded by Claude from a pasted transcript and saved only when the organiser confirms it.
Usage: the organiser's plan page at My Team › Training; the client's portal Training page (company_id); the members' My Training (next sessions, the philosophy read-only); the prep draft, session recap and weekly recap routines; the Lark pickup (lark_title); the programme read by plan (TR.7).
Reuse: any recurring series of trainings for a fixed group — a class, a scrim block, a weekly 1-1 — whose occurrences should land on members' records ahead of time. One plan per series; a group and a private session with different rhythms are two plans.
Do not: create trainings from a plan by routine (only the organiser publishes); put a learner's stars, load, skip reason or review on it (ADR 0016); use it for coaching 1-1s (company_os.coaching_one_on_ones) or events (company_os.events); store a recipient as a bare name and email (recipients carry person_id into people).
Columns:
- id: Primary key.
- type_id: The kind of training every occurrence of this plan is (training_types).
- title: What the plan is called, as its members see it; each published training takes it as its title.
- organiser_id: The person (company_os.people) who runs the plan: the teacher or coach. Only they publish, extend or change it.
- rhythm: When it meets: {weekdays: [2, 4], start: "14:00", end: "15:15", tz: "Asia/Ho_Chi_Minh"}; weekdays are ISO numbers, Monday 1 to Sunday 7, in the plan's zone.
- published_until: The last date trainings have been created up to; null until the organiser first publishes. Nothing but the organiser extends it.
- lark_title: The title of the Lark meeting the plan's sessions are recorded under, which the pickup matches recordings by; null when sessions are not recorded.
- recipients: Who receives the plan's weekly recap email: an array of {person_id, email}, the person (company_os.people) and the address of theirs the recap goes to, since a person may have more than one row. Empty when no recap is sent.
- philosophy: The programme brief every prep draft and recap reads and the members see: {purpose, halves: {presentation, reactive, split}, group_for, one_on_one_for, pressure_rule, homework_rule, good_looks_like: [{line, side}], source}; null until seeded.
- philosophy_updated_at: When the philosophy was last written; null while it is null.
- philosophy_updated_by: The person (company_os.people) who last wrote the philosophy.
- created_at: When the plan was created.
- updated_at: When the row last changed.
- archived_at: When the organiser retired the plan; its trainings keep it, nothing new is published from it.
- archived_by: The person (company_os.people) who retired it.
- open_to_learners: Whether the plan's learners see its sessions: true from creation; false keeps every session of the plan off My Training, the learner's session page and learner notifications while the organiser and the routines carry on, so a plan can be reviewed before it opens.
- company_id: The client the plan is run for, set by its organiser: the plan, its published lesson summaries and its sent weekly recaps show in that company's portal. Null for a plan run for no client, which shows in no portal.
Evidence: <generated line>

### company_os.training_plan_members
One row is: one person on one training plan's roster — every training the plan publishes while they are on it puts them on its attendance.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the organiser sets the roster on the plan page (TR.5, English Program PR 1). Taking a person off sets removed_at; the row is never deleted, and trainings already published keep that person's attendance row.
Usage: publishing a plan (who gets an attendance row); the members' My Training (which plans they are in, so they may see those plans' programme read and philosophy); the weekly recap and session recap routines (the roster a transcript is matched against).
Reuse: who is in a series. One row per person per plan; re-adding a removed person clears removed_at on the same row.
Do not: read it to list one person's plans for a manager or admin (ADR 0016); use it as attendance (that is training_attendance, per occurrence).
Columns:
- id: Primary key.
- plan_id: The plan (training_plans).
- person_id: The person (company_os.people) on it; once per plan.
- added_at: When the organiser put them on the plan.
- added_by: The person (company_os.people) who put them on it.
- removed_at: When the organiser took them off; trainings already published keep their attendance row. Never deleted.
- removed_by: The person (company_os.people) who took them off.
Evidence: <generated line>

### company_os.training_exercises
One row is: one exercise in a training programme's library — a drill, a roleplay, a writing task — that a session plan draws on, tagged by the half it serves and the skills it works.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: the training entity only: the organiser adds one on the exercise library page, or pastes a document that Claude splits into draft rows the organiser confirms (English Program PR 2). Nothing is written until confirmed.
Usage: the library page; the prep draft routine, which may name only exercises here; the session plan editor's picker.
Reuse: any reusable activity a teacher or coach runs in a session. Shared when plan_id is null; a plan's own when set.
Do not: hard-delete (retire with archived_at: a session plan that used it keeps the reference); put a learner's name or result on it.
Columns:
- id: Primary key.
- title: What the exercise is called.
- side: Which half of a session it serves: presentation (what learners must have ready) or reactive (what can only be practised live). Valid values: [presentation, reactive]
- skills: The skills it works, free tags such as pronunciation or clarifying questions; empty when untagged.
- format: How it is run: drill, roleplay, pair, solo, live, writing; free text.
- minutes_min: The shortest it takes, in minutes.
- minutes_max: The longest it takes, in minutes; at least minutes_min.
- instructions: What the teacher says and watches for.
- materials_url: A link to slides, a doc or a recording it uses; null when none.
- homework_able: True when it can be set as homework.
- created_by: The person (company_os.people) who added it.
- plan_id: The plan (training_plans) it belongs to; null for one shared across plans.
- created_at: When it was added.
- updated_at: When the row last changed.
- archived_at: When it was retired; a retired exercise cannot be chosen for a new session plan.
- archived_by: The person (company_os.people) who retired it.
Evidence: <generated line>

### company_os.training_session_blocks
One row is: one block of one session's plan — an exercise from the library or a free line, with its minutes and its place in the order.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the prep draft routine writes Claude's blocks the day before a session (English Program PR 3), and the organiser edits them on the session page. A block names a live library exercise or carries its own text, never both and never neither.
Usage: the organiser's session page; the learners' session view (what is coming); the session recap and the weekly recap, which read what was planned.
Reuse: the plan of one session, in order. One row per block; replace a session's blocks as a set.
Do not: reference a retired exercise from a new block; put a learner's name or result on it.
Columns:
- id: Primary key.
- training_id: The session (trainings) this block belongs to.
- position: Its place in the session, from 0; unique within the session.
- side: Which half it serves. Valid values: [presentation, reactive]
- exercise_id: The library exercise (training_exercises) it runs; null for a free block.
- text: A free block's own line; null when the block is a library exercise.
- minutes: How long it gets.
- created_at: When the block was written.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.training_learner_notes
One row is: one version of the teacher's living note about one learner on one plan — strong points, weak points, what to work on now — written by the teacher and read by the learner.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the organiser writes it on the learner's page, and "add to note" on a published recap appends a version (English Program PR 4, PR 7). Append-only: every save is a new row and the latest is the current note.
Usage: the organiser's learner page; the learner's own My Training, which shows the latest; the prep draft routine, which reads the latest note per learner on the plan.
Reuse: teacher-to-learner feedback on a plan. It is not honesty data: it carries no stars, load, skip reason or review (ADR 0016, amended 2026-10-12).
Do not: show it in the programme read, the admin pages, the weekly recap or any assistant tool; edit a row (append instead); let anyone but the plan's organiser write it.
Columns:
- id: Primary key.
- plan_id: The plan (training_plans) the note is about.
- person_id: The learner (company_os.people).
- strong: What the learner does well, in the teacher's words.
- weak: What holds them back.
- focus: What to work on now.
- written_by: The person (company_os.people) who wrote this version.
- created_at: When this version was written; the latest row per (plan, person) is the current note.
Evidence: <generated line>

### company_os.training_learner_feedback
One row is: one learner's feedback on one lesson — Claude's evaluation of their English from the transcript and the teacher's own feedback — read by the teacher and admins.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the session-recap routine (or the organiser's Evaluate button) writes the evaluation from the lesson's transcript for each learner on the register; the organiser writes the feedback on the lesson page (2026-10-26).
Usage: the organiser's lesson page and the admin lesson page at Talent › People › Training. Not the learner's My Training yet: Dave decided (2026-10-26) the evaluation is tested with the teacher and admins first (ADR 0016, amended).
Reuse: per-lesson feedback about one learner. The plan-level teacher's note is training_learner_notes; the class summary is trainings.recap.
Do not: show it to the learner, in the weekly recap or to any assistant tool until ADR 0016 says so; write a row for someone not on the lesson's register; store a score of the person's job performance.
Columns:
- id: Primary key.
- training_id: The lesson (trainings).
- person_id: The learner (company_os.people).
- evaluation: Claude's evaluation of the learner's English in this lesson, read from the transcript: {level, summary, strengths, improvements, examples: [{said, better}]}; null until evaluated.
- evaluation_model: The model that wrote the evaluation.
- evaluated_at: When the evaluation was written; null while it is null.
- feedback: The teacher's feedback for this learner on this lesson, in their words; null until written.
- feedback_by: The person (company_os.people) who last wrote the feedback.
- feedback_at: When the feedback was last written; null while it is null.
- created_at: When the row was created.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.training_assignments
One row is: one piece of homework set in one session, due by a time, taking the kinds of submission it names.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the organiser sets it on the session page, from Claude's suggestion or their own (English Program PR 4).
Usage: the learners' My Training (Needs you) and session view; the morning-of reminder, which tells the organiser who has submitted; the weekly recap.
Reuse: homework for the people on a session. One row per assignment; the people it is for are the session's attendance.
Do not: hard-delete (retire with archived_at); set it on a session the organiser does not run.
Columns:
- id: Primary key.
- training_id: The session (trainings) it was set in.
- due_at: When it is due.
- prompt: What to do, in the organiser's words.
- accepts: The kinds of submission it takes. Valid values: [written, upload, link, recording]
- created_by: The person (company_os.people) who set it.
- created_at: When it was set.
- updated_at: When the row last changed.
- archived_at: When the organiser withdrew it; submissions already made stay.
Evidence: <generated line>

### company_os.training_submissions
One row is: one learner's answer to one assignment — written text, an uploaded file, a link, or a recording made in the browser.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only: the learner submits on My Training or the session view (English Program PR 4). A file or recording goes browser-to-storage through a signed upload URL into the private training-uploads bucket, and only its path comes through the action. One submission per learner per assignment; a resubmission replaces it.
Usage: the organiser's session and learner pages; the learner's own view; the morning-of reminder (submitted or not); the weekly recap (homework done).
Reuse: what a learner handed in. Read a file through a signed URL, never a public one.
Do not: show one learner's submission to anyone but them and the plan's organiser; store the file bytes anywhere but the bucket.
Columns:
- id: Primary key.
- assignment_id: The assignment (training_assignments).
- person_id: The learner (company_os.people) who submitted.
- kind: Which of the four it is; the matching column is set and the others null. Valid values: [written, upload, link, recording]
- text: The written answer, when kind is written.
- url: The link, when kind is link.
- storage_path: The object's path in the training-uploads bucket, when kind is upload or recording.
- submitted_at: When it was first submitted.
- updated_at: When the row last changed; a resubmission updates it.
Evidence: <generated line>

### company_os.training_weekly_recaps
One row is: one week's recap of one training plan for the people who pay for it — drafted by a routine, edited by the organiser, sent by email on their say-so or at the deadline, or held.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity's weekly-recap routine only (English Program PR 9), a tick-driven state machine (ADR 0015): the routine creates the row on Friday and advances step; the organiser's Send, Hold and edits move it from the plan page. Sent to the plan's recipients through kernel/messaging, one interactions row per recipient.
Usage: the organiser's weekly recap page; Settings › Agents; the Inbox lines the routine sends.
Reuse: one outbound report per plan per week. The progress lines may only paraphrase the session recap lines the learners have already seen; nothing from a review, attendance word or skip reason (ADR 0016).
Do not: send without a row; put stars, load, skip reasons or review notes in the draft; hard-delete.
Columns:
- id: Primary key.
- plan_id: The plan (training_plans) the week is about.
- week_start: The Monday of the ISO week recapped; one row per plan per week.
- step: Where the run is: drafting (Claude writes it), waiting (the organiser may edit until send_after), sending, sent, held (the organiser stopped it), failed (the send errored; retried by the next tick). Valid values: [drafting, waiting, sending, sent, held, failed]
- draft: What will be sent: {this_week, attendance, progress: [{person_id, md}], next_week}; null while drafting.
- instructor_note: The organiser's own paragraph, added to the email; null when none.
- edited_at: When the organiser last edited the draft or the note.
- edited_by: The person (company_os.people) who last edited it.
- hold_reason: Why the organiser held it; set when step is held.
- send_after: When the routine sends it if the organiser has not; null before drafting finishes.
- sent_at: When it was sent.
- sent_to: Who it went to, as sent: an array of {person_id, email}.
- interaction_ids: The interactions rows the sends were logged as, one per recipient.
- attempts: How many times sending has been tried; three failures raise an alarm.
- error: The last send error; null when none.
- created_at: When the row was created.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.training_outcomes
One row is: one result a person records about themselves — a cup won, a certificate passed — with its date, recorded by them or suggested by an organiser or a certification and accepted by them. Never read about one person for someone else (ADR 0016).
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only (TR.6): the member records, edits or removes their own on My Training; an organiser suggests one to a person on a training they run; the daily certification sync suggests one when a track of the person's reaches certified, once per track. A suggestion counts only once the person accepts it; a dismissed one stays dismissed so it is not offered again.
Usage: the member's own My Training and their own personal read (TR.10). Not in the programme read as one person's record (ADR 0016).
Reuse: what a person achieved that they connect with their training. One row per outcome; the trainings or plans they credit are in training_outcome_credits.
Do not: show one person's outcomes to a manager, coach, organiser or admin, the organiser who suggested one included (ADR 0016); let anyone but the person edit, accept, dismiss or remove one; reuse coaching_member_notes for this (a different privacy model). When a person leaves, their outcomes follow their person record: kept, still theirs, never reassigned (TR.11). Removing an outcome deletes the row, like a review: "remove" means gone.
Columns:
- id: Primary key.
- person_id: The person the outcome is about and belongs to; it follows their person record, so a leaver's outcomes stay theirs and are never reassigned.
- happened_on: The day the outcome happened, as the person gives it.
- description: What the outcome was, in the person's words (or the suggester's, until the person edits it); 1 to 500 characters.
- source: Where the outcome came from: the person, an organiser's suggestion, or a certification reaching certified. Valid values: [member, organiser, certification]
- status: Whether it counts: a suggestion waits for the person's word, and only an accepted outcome is on their record. A dismissed suggestion is kept only so it is not offered again; nobody reads it. Valid values: [suggested, accepted, dismissed]
- suggested_by: The organiser who suggested it (training organiser, people.id); set exactly when source is organiser.
- certification_track: The certification track whose certified status offered it; set exactly when source is certification, and unique per person, so each track is offered once.
- answered_at: When the person accepted or dismissed a suggestion; null for their own outcomes and for a suggestion still waiting.
- created_at: When the outcome was recorded or suggested.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.training_outcome_credits
One row is: one training or one plan a person says led to one of their outcomes, held to their own register row or roster row by composite keys. Never read about one person for someone else (ADR 0016).
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only (TR.6): the person credits trainings they were on, or plans they are on, when they record or edit an outcome; an organiser's suggestion may credit the training they ran. The composite keys onto training_outcomes (id, person_id), training_attendance (training_id, person_id) and training_plan_members (plan_id, person_id) hold that a credit is always the person's own.
Usage: the member's own My Training and their own personal read (TR.10).
Reuse: the line a person draws from an outcome to the trainings that led to it. Exactly one of training_id or plan_id per row.
Do not: credit a training or plan the person was not on (the keys refuse it); read credits about one person for someone else (ADR 0016).
Columns:
- id: Primary key.
- outcome_id: The outcome credited (training_outcomes); removing the outcome removes its credits.
- person_id: The outcome's person, carried so each key can hold the credit to that person's own register row, roster row and outcome.
- training_id: The training credited (trainings), through the person's own register row on it; null when a plan is credited.
- plan_id: The plan credited (training_plans), through the person's own roster row on it; null when a training is credited.
- created_at: When the credit was given.
Evidence: <generated line>

### company_os.training_change_notes
One row is: one note the organiser of a training plan posts to its learners, saying what they changed because of the reviews. Shown on the learners' plan card while the plan is open to them; removed notes are kept and hidden.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only (TR.8): the plan's organiser posts one on the plan page, or removes one they posted.
Usage: the plan page, for its organiser, and each learner's plan card on My Training while the plan is open to learners (learner-visibility).
Reuse: anything an organiser tells a plan's learners about what changed in the plan. One row per note.
Do not: edit a note's words (a correction is a new note); delete a note (removing hides it and keeps the row); show a note on a plan closed to its learners; name in a note who asked for a change.
Columns:
- id: Primary key.
- plan_id: The plan the note is about (training_plans); its learners see it. Restricts the plan's delete, so a retired plan keeps its notes.
- body: What the organiser changed and why, in their words; 1 to 600 characters. Never edited: a correction is a new note.
- posted_by: Who posted it (people.id): the plan's organiser when they posted it. Shown to the learners by name.
- posted_at: When it was posted; the learners see the day.
- removed_at: When the organiser removed it; the learners no longer see it. Null while it is shown.
- removed_by: Who removed it (people.id); set exactly when removed_at is.
- created_at: When the row was written.
- updated_at: When the row last changed (the house trigger).
Evidence: <generated line>

### company_os.training_weekly_goals
One row is: one person's weekly training goal, the minutes a week they aim for, set on My Training. Seen only by that person.
Bucket: master · People operations
Tier: 3 support
Status: active
Origin: the training entity only (TR.12): the member sets or clears it on My Training.
Usage: the training block on the member's own My Training, where it fills the goal ring and draws the goal line.
Reuse: a member's own aim for how much training a week. One row per person.
Do not: show a goal to anyone but its person (no manager, coach, admin or programme read); keep a history of past goals; nag about a missed week; confuse it with `goals` (quarterly FAST goals from coaching).
Columns:
- person_id: The person whose goal it is (people.id); one goal each. The row goes with the person.
- weekly_minutes: Minutes of training a week the person aims for, 15 to 1200; null when they cleared it (no goal).
- created_at: When the person first set a goal.
- updated_at: When the goal last changed (the house trigger).
Evidence: <generated line>

### company_os.training_programme_narrations
One row is: one weekly story about one programme-read slice, written for one viewer from the figures that viewer saw that Monday. Shown only to that viewer, beside the slice.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the training entity only (TR.9): the Monday narration routine writes them, one per shown slice per programme viewer.
Usage: the slice cards on My Team › Training and the slice rows on Talent › People › Training, for the viewer each story was written for.
Reuse: the weekly prose about a programme-read slice. One row per viewer, week, period and slice.
Do not: show a story to anyone but its viewer; store a draft that names a number not in its figures; put a name or a note's words in figures or body; read it as a per-person view (it describes three or more people's reviews together).
Columns:
- id: Primary key.
- viewer_id: Who the story was written for (people.id): a manager, organiser or admin whose programme read showed the slice. Only they read it. The row goes with the person.
- week: The Monday (Vietnam time) the story was written for; always a Monday.
- period: The programme read's period: start (since the start), q (last 3 months) or m (last 30 days).
- grain: What the slice is: type (a training type) or plan (a training plan).
- slice_id: The training type's or plan's id, by grain. No foreign key, because it names one of two tables.
- figures: The slice's figures the story was written from: counts, the star average, the load mix, tags and skip reasons. Never a name or a note's words.
- figures_hash: A hash of figures, so identical figures seen by two viewers are written once and reused.
- body: The story, 1 to 800 characters. Kept only when every number in it is one of its figures.
- model: The model that wrote it.
- created_at: When the story was written.
Evidence: <generated line>

### company_os.quests
One row is: one quest — a Bounty (an ask with a closing date), a Raid (a session to teach the team) or a Beacon (a learning carried outside Edge8) — posted by its Giver.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the quests entity only (QS.1, spec 2026-10-20): a Giver posts a quest on /team/quests, or confirms a draft Claude wrote. The Giver closes or withdraws it; the clock closes a Bounty on its closing date. No trigger changes its state (ADR 0019).
Usage: the Quests page (tavern board, boss bounty, season banner), the manager report and the assistant's Quests tools, all through the quests read model.
Reuse: any ask that would otherwise be lost in chat, any session to teach the team, any learning carried outside. A Raid's session itself is a trainings row; the quest stores its id.
Do not: use it for work (that is a Workboard card, company_os.tasks, and there is no wire between them); hard-delete a quest (withdraw it).
Columns:
- id: Primary key.
- kind: Which kind of quest it is. Valid values: [bounty, raid, beacon]
- title: What the quest is called, as its party sees it.
- ask: What the Giver asks for, in their words; empty when the title says it all.
- giver_id: The Giver (company_os.people) who posted the quest.
- closing_date: The latest head's due time as a Saigon calendar date, kept readable from the first expand until a later migration drops it; each head's own due time is quest_heads.closes_at. Always set on a Bounty; null for an open-ended Raid or Beacon.
- required: True when the Giver was a manager or an admin at the moment of summoning: everyone called is committed from the start, there is no Accept and no Hand back, and everyone is reminded. False is an optional Bounty, which people accept to join.
- learning: True on a learning bounty: its Turn-ins become learning sparks in Spark (the Lore) unless their author keeps them out.
- state: Open until it closes (by its date or early by the Giver) or the Giver withdraws it; a withdrawn quest has no Missed. Valid values: [open, closed, withdrawn]
- closed_at: When the quest closed; set exactly when state is closed.
- withdrawn_at: When the Giver withdrew the quest; set exactly when state is withdrawn.
- host_id: A Raid's Host (company_os.people), who teaches it; null on a cold campfire waiting for one, and on every Bounty and Beacon.
- training_id: A Raid's session (trainings), created through Training's door when the campfire is lit; null otherwise.
- lit_url: A Beacon's link to the public thing, once lit; null otherwise.
- origin_idea_id: The learning spark (ideas) a Raid or a Beacon grew from through Evolve; null when it did not.
- origin_quest_id: The held Raid a Beacon grew from through Evolve; null when it did not.
- created_at: When the quest was posted.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.quest_party
One row is: one person on one quest, with their Standing and their Turn-in. A Missed is read only by the person, their managers, admins and a Giver who is a manager, one quest at a time (ADR 0020).
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the quests entity only: the Giver calls people (staff only, through the team-members picker) or a person joins; each member accepts, turns in or hands back; the clock or the Giver's early close moves those still out to missed. Every move is decided by entities/quests/lib/standing.ts; no trigger writes a standing.
Usage: the Quests page (lit portraits and HP for the party, the member's own quest log), the manager report (Missed per quest for direct reports), the assistant's open-quests tool.
Reuse: who is on a quest and where they stand. One row per person per quest.
Do not: show who is Missed to the party or to a Giver who is not a manager (ADR 0020); count a person's misses across quests anywhere; read it as performance data.
Columns:
- id: Primary key.
- quest_id: The quest (quests).
- person_id: The person (company_os.people) on this head of the quest; once per head. Only staff are ever called.
- head_id: The head (quest_heads) this row answers; with quest_id it must name a head of the same quest.
- reminded_at: When the two-hours-before reminder for this head went to this person; the routine sends once per person per head and stamps it here (QS.2).
- standing: Where this person is on this quest, written only by the quests entity's code, never by a trigger. Valid values: [called, accepted, turned_in, handed_back, missed]
- called_at: When the person was called, or joined.
- accepted_at: When the person accepted; a Turn-in without an accept sets it too, because turning in counts as accepting.
- turned_in_at: When the person turned in.
- late: True when the Turn-in arrived after the head's due time or after the head closed; it counts in full.
- handed_back_at: When the person handed the quest back.
- missed_at: When the quest closed with this person still out; kept as history when a late Turn-in lifts the Missed.
- turn_in_text: The Turn-in's text, in the person's words.
- turn_in_url: The Turn-in's link, where the quest wants one (a Beacon always does).
- note: The person's note to the Giver when they handed the head back: required when the head had been accepted, none needed when declining from Called (a required Bounty has no hand-back at all).
- created_at: When the row was inserted.
- updated_at: When the row last changed.
Evidence: <generated line>

### company_os.quest_reactions
One row is: the Giver's Reaction to one Turn-in — a line that makes the hit a critical. At most one per Turn-in.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the quests entity only: the Giver reacts to a Turn-in on their own quest. The composite foreign key onto quest_party (id, quest_id, standing) holds that a Reaction is only on a turned_in row of the same quest.
Usage: the Quests page (the critical hit, the Bounty's mood) and the person who turned in.
Reuse: the Giver's reply to a Turn-in.
Do not: use it as an approval, a review or a rating; let anyone but the quest's Giver write it.
Columns:
- id: Primary key.
- quest_id: The quest (quests); half of the foreign key onto the party row, so a Reaction is on a Turn-in of the same quest.
- party_id: The party row (quest_party) whose Turn-in the Giver reacted to; once per row.
- party_standing: Always turned_in: part of the foreign key onto quest_party (id, quest_id, standing), so a Reaction exists only on a Turn-in and that row cannot leave turned_in while it stands. Valid values: [turned_in]
- line: The Giver's line, as the person who turned in reads it.
- created_at: When the Giver reacted.
Evidence: <generated line>

### company_os.time_off
One row is: one leave request with type, dates, and approval state.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: team leave requests and HR entry.
Usage: leave views and balance math (8,605 reads).
Evidence: rows 309 · reads 8,605 · inserts 310 (stamped 28 Aug 2026)

### company_os.leave_adjustments
One row is: one manual adjustment to a person's leave balance.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: HR adjustments.
Usage: balance math (396 reads).
Evidence: rows 52 · reads 396 · inserts 60 (stamped 28 Aug 2026)

### company_os.applications
One row is: one candidate's application to one requisition, through the funnel.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: careers site applications and sourcing.
Usage: the ATS core (9,915 reads); stage moves log to `application_stage_log`.
Columns:
- chain_step: The step the hiring chain (Z.9) runs next for this application, or waits at; null when the application is not in a chain run. Valid values: [screen, triage, draft-invite, draft-decline, message-ready, send, interviewing, ask-decision, decision-ready, decide, closed].
- chain_started_at: When this application's chain run started; part of every step's tick, so a run started again reaches its first step anew.
- chain_error: Why the driver stopped the run after three failed attempts at one step; null while the run is healthy. Retry clears it.
- chain_proposal: A recruiter's proposed decision waiting for the approver, as {outcome, reason, proposedBy}; outcome is hired or rejected. Null when no decision is proposed.
- ai_screen_flags: What the resume pre-check and the screening model found in the candidate's own documents that reads as instructions to a reader or as hidden text, as an array of {source, kind, quote}; null before a screen. A flag holds the application for a person; it never advances or declines it.
Evidence: rows 319 · reads 9,915 · inserts 329 (stamped 28 Aug 2026)

### company_os.candidate_messages
One row is: one email the hiring chain drafted for one candidate on one application — an interview invitation, a decline, or a hire or rejection decision — from draft through a person's approval to send.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: Z.9 hiring chain. Drafted from templates by its draft steps (entities/hiring), edited and approved by holders of hiring.approve, sent once by its send step through sendTransactionalEmail.
Usage: the Candidate messages card on the application page; the send step's claim; the Shadow panel on the requisition page reads the shadow rows.
Reuse: every message the system sends a candidate. A sent email is also logged to interactions as before; this table holds the draft, its approval and the send claim.
Do not: draft from resume text (the templates interpolate only allowed facts); send a row that is not approved at its current version; use email_messages, which belongs to the personal email agent.
Columns:
- id: Primary key.
- application_id: The application the message is about.
- person_id: The candidate's person row, when there is one.
- kind: Valid values: [invite, decline, decision_hire, decision_reject].
- stage_id: The interview stage an invitation is for; null for other kinds.
- mode: Valid values: [shadow, live]. shadow rows are what a run in shadow mode would have sent; they are never approved or sent.
- status: Valid values: [pending, approved, sending, sent, withdrawn, failed]. pending waits for the approver; approved may be sent; sending is claimed by a send step; sent went out; withdrawn was not sent (Don't send, a closed requisition, an archived application); failed could not be sent for a reason retrying cannot fix.
- to_email: The address the message goes to, read from the candidate's person row when drafted.
- subject: The email subject.
- body_md: The message body as it will be sent (Markdown), after any edit by the approver.
- drafted_body_md: The body as the chain drafted it, kept beside what went out.
- version: A hash of recipient, subject and body; the approval is for this version, and the send step refuses any other.
- send_key: The effect's idempotency key, hiring:msg:<application>:<kind>[:<stage>], also sent as Resend's Idempotency-Key; one live message in flight per key.
- provider_ref: Resend's message id once sent; null otherwise.
- run_tick: The chain step's tick that drafted the row.
- error: Why the last send failed; null otherwise.
- approved_by: The person who approved it.
- approved_at: When it was approved.
- claimed_at: When a send step claimed it.
- sent_at: When it was sent; set exactly when status is sent.
- created_at: Row insert time.
- updated_at: Last change.

### company_os.hiring_shortlists
One row is: one shortlist the hiring chain proposed for one requisition in one round — each screened application in an advance, decline or hold lane — decided once by the approver.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: Z.9 hiring chain's shortlist step (a rule over the stored AI rating and flags, no model call); lane edits by the approver; the apply step marks it applied.
Usage: the shortlist review on the requisition page; the Shadow panel compares shadow rounds with what the recruiter did.
Reuse: the one record of proposed shortlists. Stage moves still log to application_stage_log.
Do not: treat a lane as a decision before the shortlist is approved; store resume text in items.
Columns:
- id: Primary key.
- job_requisition_id: The requisition the shortlist is for.
- round: 1 for the first shortlist of a requisition, one more for each after it.
- mode: Valid values: [shadow, live]. shadow rows are what a run in shadow mode would have proposed; they are never approved or applied.
- status: Valid values: [proposed, approved, rejected, withdrawn, applied]. proposed waits for the approver; applied once its lanes moved the applications.
- items: The lanes, as an array of {application_id, lane, rating, flags, reason}; lane is advance, decline or hold.
- version: A hash of the round and every item's application and lane; the approval is for this version.
- created_at: Row insert time.
- decided_at: When it was approved, rejected, withdrawn or applied.

### company_os.application_stages
One row is: one stage instance in one application's funnel.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: ATS stage moves.
Usage: funnel views (11,676 reads).
Evidence: rows 286 · reads 11,676 · inserts 286 (stamped 28 Aug 2026)

### company_os.job_requisitions
One row is: one open or closed hiring requisition.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: hiring flows.
Usage: 37,881 reads — the public careers site makes this the third-hottest table in the database.
Columns:
- chain_step: The step the hiring chain (Z.9) runs next for this requisition, or waits at; null when it is not in a chain run. Valid values: [ask-open, open-ready, open, collecting, shortlist, shortlist-ready, apply-shortlist, closed].
- chain_started_at: When this requisition's chain run started; part of every step's tick.
- chain_error: Why the driver stopped the run after three failed attempts at one step; null while the run is healthy. Retry clears it.
Evidence: rows 57 · reads 37,881 · inserts 60 (stamped 28 Aug 2026)

### company_os.interviews
One row is: one scheduled interview for one application.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: ATS scheduling.
Usage: interview kits and calendars.
Evidence: rows 10 · reads 726 · inserts 17 (stamped 28 Aug 2026)

### company_os.interview_interviewers
One row is: one interviewer on one interview.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: ATS scheduling.
Usage: interview kits.
Evidence: rows 22 · reads 623 · inserts 35 (stamped 28 Aug 2026)

### company_os.interview_scorecards
One row is: one interviewer's scorecard for one interview.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: interviewer submissions.
Usage: hiring decisions (704 reads).
Evidence: rows 12 · reads 704 · inserts 15 (stamped 28 Aug 2026)

### company_os.scorecard_scores
One row is: one dimension score on one scorecard.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: interviewer submissions.
Usage: scorecard rendering.
Evidence: rows 48 · reads 294 · inserts 56 (stamped 28 Aug 2026)

### company_os.offers
One row is: one formal offer extended to a candidate.
Bucket: transactional · People operations
Tier: 3 support
Status: waiting
Origin: will be written by the offer flow; 319 applications processed without a recorded offer suggests offers happen off-system today. TODO(owner)
Usage: none yet.
Evidence: rows 0 · reads 153 · inserts 0 (stamped 28 Aug 2026)

### company_os.onboarding_plans
One row is: one onboarding plan for one new team member.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: HR onboarding flows.
Usage: onboarding views (949 reads).
Evidence: rows 11 · reads 949 · inserts 14 (stamped 28 Aug 2026)

### company_os.onboarding_tasks
One row is: one task inside one onboarding plan.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: plan templates and HR edits.
Usage: onboarding checklists.
Evidence: rows 52 · reads 508 · inserts 128 (stamped 28 Aug 2026)

### company_os.performance_reviews
One row is: one performance review record for one team member in one cycle.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: review cycles.
Usage: review views (753 reads).
Evidence: rows 47 · reads 753 · inserts 57 (stamped 28 Aug 2026)
Reuse: every part of every review of a team member, whoever wrote it: the member's own part, the manager's, an extra reviewer's, and since CR.1.1 the parts of a client review (the member's, the client manager's, and the skip-manager's comments), which carry `review_cycle_id`.
Do not: write a client review part without its cycle (the table refuses it); store an average (it is computed from `ratings` and the framework's rating keys); email or notify a `client_manager` or `skip_manager` rater from any path.
Columns:
- review_cycle_id: The review cycle this part belongs to (review_cycles.id); null for the company's own reviews. A client review part always has one.

### company_os.review_frameworks
One row is: one framework, a named set of review questions and the scale they are answered on, with one form for the member and one for whoever rates them. It belongs to no client and no team; a cycle picks one.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: seeded by migration (CR.1.1) from a client's review documents; no screen creates one yet. The questions themselves are survey rows, corrected in the survey builder.
Usage: opening a review cycle (which forms to ask, which scale to stamp on each part) and every read that computes an average (which rating keys count).
Reuse: any review held on a fixed question set that is asked again and again, for a client's team or the company's own.
Do not: name a client in a framework's name or description; store questions here (they are `survey_fields`); delete a framework a cycle used (archive it).
Columns:
- id: Primary key.
- name: The framework's name as the person opening a cycle reads it. Unique among frameworks, ignoring case.
- description: What the framework is for, in a sentence or two.
- member_survey_id: The form the reviewed member fills in (surveys.id).
- rater_survey_id: The form the member's rater fills in (surveys.id), worded about the member.
- rating_scale: The key stamped on each review part's rating_scale, so ratings on different scales are never compared.
- rating_keys: The rating keys whose mean is a part's average. An average exists only when every key has a rating.
- usual_open_month: The month this framework's cycle usually opens (1 to 12), for the opening nudge; null when it has no usual date.
- usual_open_day: The day of that month the cycle usually opens (1 to 31); null with the month.
- archived_at: When the framework was retired; null while it can be picked.
- archived_by: Who retired it (people.id).
- created_at: When the row was created.
- updated_at: When the row last changed (the house trigger).
Evidence: <generated line>

### company_os.review_cycles
One row is: one cycle, one holding of a review on one framework: the members reviewed, each one's rater, and the skip-manager, from the day it is opened to the day it is closed.
Bucket: transactional · People operations
Tier: 3 support
Status: waiting
Origin: the Org entity's open-cycle command (CR.1.2), run by a holder of the reviews permission; closed by the same person or a colleague.
Usage: the cycle overview, every link check (a link works only while its cycle is open), the scheduler's reminder and its mid-year stop, the opening nudge.
Reuse: one row each time a client review is held. The cycle's members are `review_cycle_members`; the answers are `performance_reviews` rows carrying `review_cycle_id`.
Do not: reuse a cycle for a second holding (open a new one); email, message or notify the skip-manager from any path; read `skip_manager_token` anywhere but the link check; delete a cycle.
Columns:
- id: Primary key.
- company_id: The client whose team is reviewed (companies.id); null for a cycle that is not about a client.
- framework_id: The framework the cycle runs (review_frameworks.id).
- name: The cycle's name as people read it, such as the month and year it covers. Unique per client, ignoring case.
- opened_by: Who opened the cycle (people.id). They are told when parts are submitted.
- opened_at: When the cycle was opened and its members were asked.
- closed_at: When the cycle was closed; null while it is open. Closing stops every link in the cycle.
- closed_by: Who closed it (people.id).
- skip_manager_person_id: The skip-manager, the person at the client the client managers answer to (people.id); null when the cycle has none.
- skip_manager_token: The secret in the skip-manager's personal link; null when there is no skip-manager or the link was cancelled. Never shown to anyone but the person running the cycle.
- skip_manager_link_copied_at: When the person running the cycle last copied the skip-manager's link to send it herself.
- skip_manager_link_cancelled_at: When the skip-manager's link was cancelled without a replacement; cleared when a new link is issued.
- created_at: When the row was created.
- updated_at: When the row last changed (the house trigger).
- due_date: The day the cycle's parts are due, a calendar day in the client's time zone; null for no due date. Only a cycle with a due date sends the reminder.
- member_email_mode: How the members are emailed about the cycle, chosen by the person running it; null until chosen. now and scheduled are sent by the app; manual means she emails them herself and the app sends nothing. Valid values: [now, scheduled, manual]
- member_email_scheduled_at: The moment a scheduled member email goes, resolved from the chosen day and time (or the client's working-day start) when the plan is saved. Set exactly when the mode is scheduled.
- member_email_sent_at: When the app sent the member email; null until sent. Only for the now and scheduled modes; the scheduler sends a plan only while this is null.
- member_email_manual_marked_sent_at: When the person running the cycle marked her own member email sent; only in manual mode, null until marked.
- member_reminder_sent_at: When the due-date reminder went to the members who had not sent their part; null until sent. Needs a due date, and never set in manual mode, which has no reminder.
Evidence: <generated line>

### company_os.review_cycle_manager_links
One row is: one client manager's personal link for one review cycle, which opens a page listing every member they rate in that cycle and each member's form.
Bucket: transactional · People operations
Tier: 3 support
Status: waiting
Origin: the Org entity's cycle commands (CR.5.6): a row is made when a client manager is first given a member in a cycle, and its link is copied, cancelled or reissued by a holder of the reviews permission. The CR.5 migration backfilled one row per client manager of each cycle open on 17 Nov 2026.
Usage: the manager's page in the client portal (the link check), the cycle overview's "Send the client their links" card.
Reuse: the one link a client manager is sent for a cycle. Which members they rate is `review_cycle_members.client_manager_person_id`; their answers are `performance_reviews` rows of rater kind client_manager.
Do not: email, message or notify the manager from any path (the person running the cycle sends the link herself); read `access_token` anywhere but the link check, the copy action and the owner's link state (`manager-link-state.ts`, for the overview's links card and the member page); delete a row (cancel it), except when a change of client manager leaves no member row of the cycle naming the manager: that row is cancelled and then deleted, since its key to people has no ON DELETE and would stop the person being deleted from the CRM; store a member list here.
Columns:
- id: Primary key.
- cycle_id: The cycle (review_cycles.id).
- client_manager_person_id: The client manager the link belongs to, a person at the client (people.id). One row per manager per cycle.
- access_token: The secret in the manager's personal link, 32 random bytes in URL-safe base64. Unique; replaced when the link is reissued. Never shown to anyone but the person running the cycle.
- copied_at: When the person running the cycle last copied the link to send it herself; null until copied, and cleared when the link is reissued.
- cancelled_at: When the link was cancelled without a replacement; null while it works, and cleared when a new link is issued.
- created_at: When the row was created.
- updated_at: When the row last changed (the house trigger).
Evidence: <generated line>

### company_os.review_cycle_members
One row is: one team member's place in one review cycle: who rates them, and what the person running the cycle has decided about their review.
Bucket: transactional · People operations
Tier: 3 support
Status: waiting
Origin: the Org entity's cycle commands (CR.1.2 onward): opening a cycle, adding or withdrawing a member, changing their client manager, unlocking, waiving, writing the HR summary, releasing.
Usage: the cycle overview (a member's stage is derived from this row and their review parts), the rules that decide who may see a review, the member's own review page after release.
Reuse: per-member state of a cycle that is not an answer. Answers are `performance_reviews` rows.
Do not: store a stage (it is derived); delete a row to remove a person (set `withdrawn_at`); show `hr_summary` to the member before `released_at` is set; treat a null `released_at` as "nothing to hide" when the read failed.
Columns:
- id: Primary key.
- cycle_id: The cycle (review_cycles.id).
- team_member_id: The team member reviewed (team_members.id). One row per member per cycle.
- client_manager_person_id: The member's client manager, the person at the client who rates them (people.id); null when the rater is not a client contact.
- rater_unlocked_at: When the rater's part was opened before the member submitted theirs; null when the usual order holds.
- rater_unlocked_by: Who unlocked it (people.id).
- hr_summary: The HR summary, a note the person running the cycle writes about this member's review. Shown to the member only after release.
- skip_waived_at: When the wait for the skip-manager's Reviewed mark was waived for this member; null when it was not.
- skip_waived_by: Who waived it (people.id).
- released_at: When the review was released to the member; null until then. Before it, the member sees only their own part.
- released_by: Who released it (people.id).
- withdrawn_at: When the member was taken out of the cycle; null while they are in it. Their rows stay.
- created_at: When the row was created.
- updated_at: When the row last changed (the house trigger).
Evidence: <generated line>

### company_os.survey_responses
One row is: one person's response session to one survey.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: survey submissions.
Usage: pulse reporting (3,775 reads).
Evidence: rows 314 · reads 3,775 · inserts 318 (stamped 28 Aug 2026)

### company_os.survey_answers
One row is: one answer to one field within one response.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: survey submissions.
Usage: pulse reporting (2,433 reads).
Evidence: rows 1,115 · reads 2,433 · inserts 1,124 (stamped 28 Aug 2026)

### company_os.survey_assignments
One row is: one survey assigned to one person, open until they answer it.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: "Assign to" on a survey's builder page; created 3 Oct 2026 (`20261003140000_survey_assignments`) for the post-retreat team survey.
Usage: the "Open surveys" block on the /team home, the assignee list on the builder, and the daily survey-reminders cron ask "what is still open for this person"; the submit API closes the row when the signed-in respondent matches.
Reuse: who owes a survey only. The answers stay in `survey_responses` and `survey_answers`; performance reviews keep their own rows in `performance_reviews`. One survey serves many events: `cohort_slug` names the event, the same value `survey_responses.cohort_slug` carries.
Do not: assign the same person the same survey twice for one event (unique on survey_id, person_id, cohort_slug, nulls not distinct).
Columns:
- id: Primary key.
- survey_id: The survey assigned, referencing surveys.id; deleting the survey deletes its assignments.
- person_id: The person who owes it, referencing people.id; matched against the signed-in respondent when they submit.
- cohort_slug: The event the survey is about (events.slug), the same value survey_responses.cohort_slug carries; null for a survey not tied to an event. The portal and reminder links add it as ?cohort=.
- assigned_by: Email of the admin who assigned it.
- assigned_at: When it was assigned.
- due_on: Optional date it is due; shown to the person and in the reminder.
- completed_at: When the person submitted a response; null while it is open.
- response_id: The response that closed it, referencing survey_responses.id; null for an anonymous survey, so the assignment never de-anonymizes the answer.
- last_reminded_at: When the reminder cron last emailed the person about it.
- reminder_count: How many reminder emails have listed it.
Evidence: rows 5 · inserts 5 (stamped 3 Oct 2026)

### company_os.ddl_log
One row is: one schema change that reached production, with the migration that declared it.
Bucket: log · Platform
Tier: 3 support
Status: active
Origin: the `edge8_ddl_guard` event triggers (`20261003160000_ddl_guard`), after three migrations in eight days reached production from files no pull request had carried. A DDL command on `company_os`, `public` or `htt` is refused unless the session declares the migration it applies, and an allowed one is written here.
Usage: read by a human asking who changed the schema and under which migration; nothing in the app reads it.
Reuse: never written by application code; `scripts/apply-migration.mjs` is the one door that declares a migration.
Evidence: rows 0 · inserts 0 (stamped 3 Oct 2026)

### company_os.ddl_proof_abort
One row is: never kept. A transaction that declared itself a proof (`edge8.proof = on`) and ran a schema change inserts here, and a deferred constraint trigger raises at commit, so the transaction can only roll back.
Bucket: log · Platform
Tier: 3 support
Status: active
Origin: `20261003160000_ddl_guard`, so the rolled-back proofs CLAUDE.md requires, and the db-review packet's trial run, work with the guard in place without giving anyone a way to keep a change.
Usage: nothing reads it; its only job is to be written in a transaction that is about to be refused.
Evidence: rows 0 · inserts 0 (stamped 3 Oct 2026)

### company_os.goals
One row is: one quarterly FAST goal for a team member, laddered to the Eight Edges tree, with member-authored measures.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching flows; renamed from `coaching_goals` 28 Aug 2026 (the legacy empty `goals` table was dropped and this promoted to the name).
Usage: coaching workspace and goal reviews (985 reads).
Reuse: individual goals live here; company-level objectives are `objectives` + `key_results`.
Evidence: rows 15 · reads 985 · inserts 49 (stamped 28 Aug 2026)

### company_os.coaching_goal_comments
One row is: one comment on one FAST goal.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching UI — shipped and working; zero comments ever left.
Usage: goal detail reads it (411 reads).
Evidence: rows 0 · reads 411 · inserts 0 (stamped 28 Aug 2026)

### company_os.coaching_checkins
One row is: one coaching check-in record.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching flows.
Usage: coaching timeline (735 reads).
Evidence: rows 8 · reads 735 · inserts 8 (stamped 28 Aug 2026)
Reuse: read it for what the member wrote before a 1-1, and for the coach's note back.
Do not: write message_markdown — the AI check-in essay it held is retired (K.15).
Columns:
- id: Synthetic primary key.
- coaching_profile_id: The coaching profile this check-in belongs to; cascades on delete.
- sent_at: When the row was opened for the upcoming 1-1, and the stamp that makes the link-only nudge once per cycle.
- message_markdown: The retired mid-cycle check-in message; nullable and no longer written, kept so old rows stay readable.
- responded_at: When the member last saved a non-empty answer; null while the form is untouched.
- moved_md: What the member wrote moved since the last 1-1, verbatim; null when they wrote nothing.
- stuck_md: What the member wrote is stuck, verbatim; null when they wrote nothing.
- talk_md: What the member wants to talk about in the 1-1, verbatim; null when they wrote nothing.
- coach_note_md: The coach note back on this pre-meeting form; visible to the member as soon as it is written.
- created_at: When the row was created.

### company_os.coaching_commitments
One row is: one commitment made in coaching, tracked to completion.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching one-on-ones.
Usage: commitment follow-up (946 reads).
Evidence: rows 51 · reads 946 · inserts 55 (stamped 28 Aug 2026)
Columns:
- ask_now_sent_at: When the member last used "Ask now" on this blocked commitment to reach their coach; null until they ever have. One send per card per Saigon day is enforced against it (K.22).

### company_os.coaching_commitment_history
One row is: one recorded change to one coaching commitment — a reword or a board move.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the commitment board on /team/my-coaching and the coach profile page.
Usage: the "changed N×" count on a commitment card, and the audit trail behind a target that moved.
Reuse: read it to show how a commitment's wording or status got where it is.
Do not: read it for the current wording or status — coaching_commitments holds those.
Columns:
- id: Synthetic primary key.
- commitment_id: The coaching commitment this change was made to; cascades on delete.
- changed_by: team_members.id of whoever made the change; null for a cron or backfill.
- changed_at: When the change was written.
- title_before: The wording before a reword; null when the change was a move.
- title_after: The wording after a reword; null when the change was a move.
- status_before: The status before a move; null when the change was a reword.
- status_after: The status after a move; null when the change was a reword.

### company_os.coaching_context
One row is: one standing context note for one person's coaching.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coach entry.
Usage: coaching prep.
Evidence: rows 6 · reads 137 · inserts 6 (stamped 28 Aug 2026)

### company_os.coaching_one_on_ones
One row is: one coaching one-on-one session record.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching flows (the legacy one_on_ones tables were dropped 27 Aug 2026).
Usage: coaching workspace (3,053 reads).
Evidence: rows 27 · reads 3,053 · inserts 27 (stamped 28 Aug 2026)
Columns:
- prep_member_edits: The members amendments to the shared prep as {"struck": [...], "added": [...]}; null when nothing changed. The coachs prep is never rewritten by it (K.21).
- held_source: How a held 1-1 was held: meeting (null on older rows) or written, when the pre-meeting answers plus the coach's reply counted as the 1-1 (K.35).
- coach_voltage_md: The coach's one-line private note on their own energy before the 1-1; coach-tier only, never selected for the member, cleared when the meeting is marked held (K.23).
- starts_at: The Saigon wall-clock start time, set from the profile preference when the row is scheduled; null when the meeting has a date but no time (K.34).
- led_by: The team member who led this session when it was not the profile's coach (a dotted-line or skip-level leader); null means the coach led it.
- kind: What kind of session this was: one_on_one, or goals_check (a short session on the member's goals that does not count toward the 1-1 rhythm).
- moved_from: The date this 1-1 sat on before its last move; null on a 1-1 that was never moved, and overwritten by each move (K.33).
- move_reason: The one line the coach wrote for why this 1-1 moved; null on a 1-1 that was never moved (K.33).
- marked_held_on: The business date the coach marked this 1-1 held by answering that it happened; null while it is not held, when a recording or the written exchange marked it held (those prove the day), and on 1-1s marked held before 27 Sep 2026. Held late is marked_held_on after held_on, written by the coach's own answer, never by a routine (A.31, ADR-0010).
- goal_draft: The FAST goal the model drafted from this 1-1's Minutes and the client's status reports; coach-tier only, never selected for the member; null when the model found no clear goal (T2.134).
- goal_draft_state: Where the coach is with the drafted goal: proposed, accepted (written to goals as drafted), edited (written after the coach changed it) or dismissed (goals untouched); null exactly when goal_draft is null.
- goal_draft_decided_at: When the coach accepted, edited or dismissed the drafted goal; null while it is proposed.
- goal_draft_decided_by: The team member who accepted, edited or dismissed the drafted goal; null while it is proposed.

### company_os.coaching_priorities
One row is: one current priority for one person in coaching.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching flows.
Usage: coaching prep (609 reads).
Evidence: rows 9 · reads 609 · inserts 9 (stamped 28 Aug 2026)

### company_os.coaching_talking_points
One row is: one talking point queued for one person's next one-on-one.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: coaching flows.
Usage: session prep.
Evidence: rows 1 · reads 174 · inserts 1 (stamped 28 Aug 2026)

### company_os.coaching_member_notes
One row is: one note the member wrote for themselves between 1-1s — a win, a moment, something worth remembering.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the member's History tab (K.19).
Usage: the brag document, and the draft offered under "What moved" on the next 1-1 form.
Evidence: new table (K.19, 17 Sep 2026)
Reuse: read it for what the member noticed between meetings, in their own words.
Do not: use it for agenda items (coaching_talking_points) or for the pre-meeting form (coaching_checkins); and never slice it by person as a metric.
Columns:
- id: Synthetic primary key.
- coaching_profile_id: The coaching profile whose member wrote this note; cascades on delete.
- body: What the member wrote, verbatim, one to a thousand characters.
- created_at: When the note was written, which is what orders the list and decides whether it is newer than the last 1-1.
- archived_at: When the member tidied the note away; null while it is live. Archived rather than deleted so the brag document keeps what it already quoted.

### company_os.coaching_noticed
One row is: one sentence somebody wrote about a specific piece of work a person did, tied to a company value.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: a coach's profile page for a person they coach (L.4).
Usage: that person's own growth timeline and their brag document. Nowhere else.
Evidence: new table (L.4, 18 Sep 2026)
Reuse: read it for what has been said about ONE person's work, by that person's coaching profile id.
Do not: count it, sum it, rank it, aggregate it across people, put it on a dashboard, join it to a review cycle, or build any query that answers "who has the most". This table exists to be read by the person it is about and nobody else; a leaderboard over it is the failure mode it was designed against, and the wanting is the bug. There is deliberately no reader here that takes a list of profile ids.
Columns:
- id: Synthetic primary key.
- coaching_profile_id: The coaching profile of the person the sentence is about; cascades on delete.
- written_by: The team member who wrote it. Shown to the receiver so a kind sentence has an author, never grouped on.
- value_id: The company value the behaviour showed, from core_values. Nullable so retiring a value never deletes the sentences written under it.
- body: The sentence, in the writer's own words. Names a behaviour and a piece of work, not a trait.
- subject: What the work was, so the sentence has something to point at; optional.
- noticed_on: The Saigon date it was written, which is where it sits on the timeline.
- created_at: Insert timestamp.
- archived_at: When it was tidied away; null while live. Archived rather than deleted so a brag document keeps what it already quoted.

### company_os.kudos
One row is: one thank-you one teammate gave another — a line saying what they appreciated, shown on the team Home's board for the month it was given.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the Kudos card on the team Home (/team), written by the person giving it (TH.1.8). Peer to peer; a coach's note about a coached person's work is coaching_noticed, not this.
Usage: the team Home's board for the current Saigon month and the keepsake page for each past month; the receiver's inbox note (kind kudos.received).
Reuse: read it for a month's board (given_on within the month, newest first) or for what one person was thanked for, shown to everyone in the company.
Do not: count it, sum it, rank it, aggregate it by person, build a "most thanked" or "most giving" list, put it on a dashboard, or join it to a review or a goal. Ranking people on recognition received reduces how much they help each other (Evans, Presslee and Vandenberg); the board is a wall of thanks, never a score. There is deliberately no reader here that groups by person.
Columns:
- id: Synthetic primary key.
- from_person_id: The person who gave the kudos; their face and name sit beside the note.
- to_person_id: The person thanked, who gets an inbox note. Never the same person as from_person_id.
- body: The thank-you, in the giver's own words, one line of up to 280 characters.
- given_on: The Saigon date it was given, which decides the month's board it sits on.
- created_at: Insert timestamp; orders the board, newest first.
- archived_at: When it was taken down; null while live. Archived rather than deleted, so a month's keepsake page stays honest about what was there.
- archived_by: The person who took it down — the giver, or an admin.

### company_os.quest_heads
One row is: one head of a Bounty — one ask with its own due time. A Bounty has one or more; two or more make a Hydra. A Standing and a Turn-in are per head.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the quests entity only: the Giver writes the heads when they summon a Bounty on /team/quests (QS.1), and the head's close (by its due time or early by the Giver) stamps closed_at. No trigger closes a head or moves a Standing (ADR 0019).
Usage: the Quests page, which draws one HP bar per head; the reminder routine (QS.2), which finds heads due within two hours and reminds everyone still out on them.
Reuse: any question about one ask inside a Bounty and its due time. A party row (quest_party) names its head by head_id, so who answered which ask is read there.
Do not: use it for Raids or Beacons, which have no heads; read it as a Workboard subtask or join it to company_os.tasks (no quest is a card, ADR 0019); total a person's answers across heads or quests (ADR 0020); hard-delete a head.
Columns:
- id: Primary key.
- quest_id: The Bounty (quests) this head belongs to.
- position: The head's place in the order the Giver wrote them, from 1; once per quest.
- ask: What this head asks for, in the Giver's words.
- closes_at: The head's due time (a date and a time of day, shown in Saigon): after it the head stops expecting Turn-ins, and a Turn-in is late and still counts.
- closed_at: When the head closed, by its due time or early by the Giver; null while open.
- created_at: When the head was written, with its quest.
- updated_at: When the row last changed.

### company_os.quest_hands
One row is: one raised hand — one person saying they want to learn one topic. Three hands on a topic make a cold fire on the Quests page; whoever lights it hosts the Raid, the rows then sit under that Raid, and a hand taken back is a row deleted.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the quests entity only (QS.5, spec revised 2026-10-21): a person raises a hand on /team/quests with one click on a wanted topic or by typing a topic; lowering it deletes their own row; Light it stamps quest_id on every hand of the topic when it creates the Raid. No trigger touches it.
Usage: the Quests page's Campfires section counts hands per topic_key (three make a cold fire) and lists the topics still under three; nothing else reads it.
Reuse: any question of how many people want to learn a topic that nobody has taught yet.
Do not: name who raised a hand anywhere but the count (the page never shows who has not asked, and never lists who did); keep a history of hands taken back (the row is deleted); read it as a Training register (seats live in Training); total a person's hands across topics.
Columns:
- id: Primary key.
- person_id: Who raised the hand (company_os.people). Seen by nobody but the count; the page never names who wants a topic.
- topic: The topic as the first hand typed it, trimmed and never blank; the words the cold fire shows.
- topic_key: The topic normalised (lower case, trimmed, inner spaces collapsed), generated, so hands on the same topic meet under one key.
- quest_id: The Raid this topic became once someone lit it; null while the topic is still wanted.
- created_at: When the hand was raised.
Evidence: <generated line>

### company_os.ladder_positions
One row is: one person's place on one ladder — their Points, the Tier the points reach, their Division or Stars, and the act counts behind them. A cache rebuilt from source rows; read by the person alone through the ladders door (ADR 0021).
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the ladders entity only (LD.1, spec 2026-10-21): `recomputePerson` upserts both rows of a person from their acts (Turn-ins and lit Beacons in quest_party, sparks in ideas, Raids hosted with an attendee through trainings and training_attendance, shipped leaf cards in tasks). Written by an event subscriber when an act lands and by the nightly replay; nothing increments it, every write is a recompute. No trigger writes it.
Usage: `myStanding(reader)` on the ladders door, for the reader about the reader; `wornTiers(ids)` reads the held tier of a person who chose to wear it. No manager view, report, export, routine or assistant tool reads it (ADR 0021).
Reuse: nothing outside the ladders entity reads or writes it; a page that wants a worn tier asks the door. Safe to empty and rebuild at any time.
Do not: read it to compare people, total a team or rank anyone (the 13 September rule; the carve-out is the person reading their own); treat the tier here as the one held — the held tier is the highest tier unlock in ladder_unlocks.
Columns:
- person_id: The person (company_os.people) whose place this is.
- ladder: Which ladder. Valid values: [learn_share, builder]
- points: The person's Points on this ladder, to one decimal place (a 0.05 card is 0.5 points); thresholds compare the exact value, pages show it rounded down. Recomputed from source rows, never incremented.
- tier: The Tier the points reach on this ladder. The Tier the person holds is their highest tier unlock in ladder_unlocks, which never goes down. Valid values: [iron, bronze, silver, gold, platinum, emerald, diamond, master, grandmaster, challenger, sovereign, herald, guardian, crusader, archon, legend, ancient, divine, immortal]
- division: On Learn & Share, the Division within the tier, 4 (its start) up to 1 (three quarters of the way to the next); null at Sovereign and on Builder.
- stars: On Builder, the Stars within the medal, 1 (its start) up to 5; null at Immortal and on Learn & Share.
- immortal_band: On Builder at Immortal, which of the three medals the points reach (1 at 60,000, 2 at 120,000, 3 at 250,000); null everywhere else. From outside, all three are simply Immortal.
- counts: The act counts behind the points: on Learn & Share hits (Turn-ins by head), sparks, fires (Raids hosted that someone came to) and beacons; on Builder cards (leaf cards shipped) and humanTokens.
- computed_at: When this row was last recomputed.
Evidence: <generated line>

### company_os.ladder_unlocks
One row is: one Tier reached or one Badge found by one person, written once and never taken away. The highest tier unlock on a ladder is the tier the person holds, so a corrected source row lowers points but never a tier (ADR 0021, "only up"). Updated only to mark it shown; never deleted.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: the ladders entity only: `recomputePerson` inserts a tier unlock for every tier the points reach that the person had not reached before (an event subscriber or the nightly replay leaves it unshown; the launch backfill marks it shown), and a badge unlock with its witness row (LD.7). The service role holds insert and a column-level update on shown_at alone, so no writer can change or delete one.
Usage: `myStanding(reader)` lists the reader's own, found and waiting to be shown; the rank-up gate (LD.5) shows the unshown tier unlocks to the person they belong to and nobody else.
Reuse: nothing outside the ladders entity reads or writes it. A rank-up is deliberately not a bus fact: a fact naming a person's new tier is the read the fence forbids.
Do not: publish a row on kernel/events, notify anyone but the person, delete a row, or update anything but shown_at (the grant refuses it).
Columns:
- id: Primary key.
- person_id: The person (company_os.people) who reached the tier or found the badge.
- kind: A Tier reached, or a Badge found. Valid values: [tier, badge]
- ladder: Which ladder the tier is on, or which ladder's acts a badge reads; both for a badge that reads either. Valid values: [learn_share, builder, both]
- key: The tier (iron … sovereign, herald … immortal) or the badge id from the catalogue; once per person and kind.
- unlocked_at: When the recompute that found it ran.
- witness_table: For a badge, the table of the row that proves it (quest_party, ideas, tasks, training_attendance); null for a tier.
- witness_id: For a badge, the id of the witness row; null for a tier.
- source: Which recompute wrote it: an event subscriber, the nightly replay, or the launch backfill, which marks everything it credits as shown. Valid values: [event, replay, launch]
- shown_at: When the person saw the rank-up or the badge drop; null while it waits. The only column ever updated.
Evidence: <generated line>

### company_os.ladder_display
One row is: one person's own choices about what teammates may see of their ladders and badges — which tiers they wear, their banner, their title, the stats they switched on and their display case. Everything starts hidden; only the person edits it.
Bucket: master · People operations
Tier: 3 support
Status: active
Origin: the ladders entity only, through the person's own commands (`setWear`, `setDisplay`, LD.4 and LD.6, and the game style switch, QS.11), each guarded by ladders.mine and acting on the reader's row. The rank-up's Show it writes the wear switch the same way. The Quests page head's switch writes `game_style` through a kernel seam the composition root fills from the ladders door, because quests may not import ladders. Nothing else writes it, and a rebuild of ladder_positions never touches it.
Usage: `wornTiers(ids)` on the ladders door reads which tiers a person chose to wear, and with `{ profile: true }` the banner, title, shown stats and display case; `myStanding(reader)` returns the reader's own row whole.
Reuse: nothing outside the ladders entity reads or writes it; a face anywhere on the team surface gets its border through `kernel/shell/faces.wornTiersFor`, which the composition root fills from the door.
Do not: read a person's row to learn what they hid (a false switch means teammates see nothing, never "no tier"); show anything from it on the admin surface or the client portal.
Columns:
- person_id: The person (company_os.people) whose choices these are; one row each.
- wear_learn_share: True when the person wears their Learn & Share tier as a border round their face; off until they choose.
- wear_builder: True when the person wears their Builder medal on their profile plaque and postcard; off until they choose.
- banner: The scene at the top of their profile: a place from the Quests world, or their own photo. Valid values: [meadow, dragon, hydra, lighthouse, photo]
- title_badge: The id of the found badge whose name they wear as a title under their name; null for no title.
- shown_stats: The stats they switched on for teammates (hits, sparks, fires, beacons, cards, humanTokens); empty until they choose.
- display_case: Up to five found badge ids, in order; the first three are the postcard's stickers.
- game_style: True while the person sees Quests in its game style, monsters and HP, and the Ladders' full-screen rank-up and badge drops; false shows the plain view, where My Week's plant grows as people answer, and quiets the Ladders. On for everyone until the person turns it off, from the Quests page head.
- updated_at: When the row last changed.
Evidence: <generated line>

### Other · Plans & designs

### company_os.strategies
One row is: one company strategy document record.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: leadership planning.
Usage: strategy surfaces (187 reads).
Evidence: rows 1 · reads 187 · inserts 2 (stamped 28 Aug 2026)

### company_os.objectives
One row is: one company objective in the OKR tree.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: OKR planning.
Usage: OKR views (890 reads); key results ladder to it.
Evidence: rows 4 · reads 890 · inserts 10 (stamped 28 Aug 2026)

### company_os.key_results
One row is: one measurable key result under one objective.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: OKR planning; progress logs to `kr_logs`. The `metrics`/`metric_readings` tables were dropped 27 Aug 2026; measurement lives in KR values.
Usage: 6 tables reference it; OKR views (935 reads).
Evidence: rows 20 · reads 935 · inserts 35 (stamped 28 Aug 2026)

### company_os.client_roadmap_groups
One row is: one grouping on one client's roadmap.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: delivery planning.
Usage: client roadmap rendering (956 reads).
Evidence: rows 7 · reads 956 · inserts 7 (stamped 28 Aug 2026)

### company_os.client_roadmap_overview
One row is: one client roadmap's overview block.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: delivery planning.
Usage: client roadmap rendering.
Evidence: rows 2 · reads 385 · inserts 2 (stamped 28 Aug 2026)

### company_os.program_plans
One row is: one AI program's plan document record.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: program setup.
Usage: program surfaces.
Evidence: rows 1 · reads 142 · inserts 1 (stamped 28 Aug 2026)

### htt.project_goals
One row is: one goal set for a tracked project in the token tracker.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: tracker flows.
Usage: project summary generation.
Evidence: rows 49 · reads 15 · inserts 56 (stamped 28 Aug 2026)

### company_os.event_agenda_blocks
One row is: one agenda block within one event's schedule.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: event planning.
Usage: agenda rendering (1,552 reads).
Evidence: rows 47 · reads 1,552 · inserts 61 (stamped 28 Aug 2026)

### company_os.event_agenda_staff
One row is: one staff assignment to one agenda block.
Bucket: other · Plans & designs
Tier: 3 support
Status: hold
Origin: created 1 Aug 2026; never written; event pages query it (693 reads). Finish the feature or remove the code path and drop. TODO(owner)
Usage: queried on event pages against empty.
Evidence: rows 0 · reads 693 · inserts 0 (stamped 28 Aug 2026)

### company_os.event_talks
One row is: one link between an event and a talk on its program.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: event planning.
Usage: event program rendering.
Evidence: rows 12 · reads 136 · inserts 12 (stamped 28 Aug 2026)

### company_os.ideas
One row is: one captured idea in the R&D funnel.
Bucket: other · Plans & designs
Tier: 3 support
Status: active
Origin: team submissions.
Usage: idea review (903 reads).
Evidence: rows 12 · reads 903 · inserts 12 (stamped 28 Aug 2026)

### company_os.idea_reactions
One row is: one person's reaction to one idea — an admire, a me-too, a skip, or a check-in answer on a learning they said they would try.
Bucket: transactional · Plans & designs
Tier: 3 support
Status: active
Origin: the /team/ideas deck and spark page (ID.2.6, ID.2.9), through the ideas entity's writers. Service role only; the assistants' SQL roles are revoked.
Usage: the deck (what a person has already answered), the spark page (who admires it), Your sparks (what came back on your ideas).
Reuse: any one-tap answer a person gives to an idea. A written reply is a build (idea_builds), not a reaction.
Do not: count reactions per person into any view, rank ideas or people by them, or show a skip to anyone; a skip exists only so the deck stops serving that idea. Withdraw by archiving, never by deleting.
Columns:
- id: Primary key.
- idea_id: The idea reacted to (company_os.ideas).
- person_id: The person who reacted (company_os.people).
- kind: What the reaction says: admire thanks the author; me_too is "I have hit this too" on an idea to build and "I will try this" on a learning; skip only stops the deck serving the idea and is never shown to anyone; held, trying and unstuck answer the check-in on a learning. Valid values: [admire, me_too, skip, held, trying, unstuck]
- created_at: When the reaction was made.
- archived_at: When the reaction was withdrawn; null while it stands. Only one live reaction of each kind per person and idea.
- archived_by: Who withdrew it (company_os.people).
Evidence: <generated line>

### company_os.idea_builds
One row is: one line a teammate added to an idea — their own case, a twist, or what they would try.
Bucket: transactional · Plans & designs
Tier: 3 support
Status: active
Origin: the spark page's Build on it and the deck (ID.2.7), through the ideas entity's writers. Service role only; the assistants' SQL roles are revoked.
Usage: the spark page's builds thread; the first build moves a spark to Echoed.
Reuse: any written reply on an idea. A comment on a Workboard card is task_comments.
Do not: hard-delete a build (archive it), or count builds per person.
Columns:
- id: Primary key.
- idea_id: The idea built on (company_os.ideas).
- person_id: The person who wrote the build (company_os.people).
- body: The build as written, 1 to 500 characters.
- created_at: When it was posted.
- archived_at: When it was taken down; null while it shows.
- archived_by: Who took it down (company_os.people).
Evidence: <generated line>

### Other · Content & knowledge

### company_os.documents
One row is: one stored document reference (file metadata, not the file itself).
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: document upload flows.
Usage: 4 tables reference it; document lists (1,081 reads).
Evidence: rows 288 · reads 1,081 · inserts 291 (stamped 28 Aug 2026)

### company_os.library_documents
One row is: one document published to the private workflows library — the gated internal library at /workflows/private, one row per document per brand.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: the library publisher (entities/library) — an admin action or its CLI, which uploads the body to the `library` Storage bucket and writes this row. Nothing else writes it; publishing is an upload, never a deploy.
Usage: the brand index pages and the document route under /workflows/private read it; `getDocumentedWorkflowsTotal` counts the workflow-category rows.
Reuse: any document published to the private library goes here, whatever the brand. A document attached to a person, company or program is a different grain and belongs in `documents` or `program_documents`.
Do not: use for public marketing content (that is `marketing_content`), for a file attached to a spine entity (`documents`), or for the assistant's company facts (`company_information`). Do not hard-delete a row; set `archived_at`.
Columns:
- id: Primary key.
- slug: URL segment identifying the document within its brand, lowercase and extension-less; the canonical URL is /workflows/private/<brand>/<slug>. Unique per brand.
- brand: Which of the private libraries the document belongs to — one per brand the company operates. The column's check constraint carries the list; it is not repeated here because this file is mirrored publicly.
- title: The name people see in the index and the browser tab.
- description: One sentence shown under the title on the index page, and the text the index search matches.
- category: The index tab the document appears under. Valid values: [plan, workflow, docs, prototype, data]
- tags: Free labels for filtering, in addition to the single category.
- storage_path: Path of the document body inside the private `library` Storage bucket. The bytes never live in the repo.
- content_hash: Hash of the stored body, used as the cache-busting query value so a republished document is fetched fresh while an unchanged one stays cacheable.
- byte_size: Size of the stored body in bytes, after the publisher unpacks any self-extracting bundle and extracts inlined data URIs.
- visibility: Who may read the document once the library itself is unlocked. Valid values: [gated, staff]
- sort_order: Position in its brand's index, highest first; replaces position in the old TypeScript array, which is what made every publish conflict.
- published_at: When the document was first published.
- updated_at: When the row last changed; maintained by a trigger.
- published_by: The person who published it, referencing people.id.
- archived_at: When the document was unpublished. A non-null value hides it from every index and from the document route; rows are never hard-deleted.
- archived_by: The person who unpublished it, referencing people.id.
Evidence: <generated line>

### company_os.notifications
One row is: one fact that matters to one person, in their inbox — a card of theirs finished or set aside by someone else, a subtask ticked on their card, their leave approved, a hire on their requisition, a deal they own won, an invoice of a company they own paid.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the notifications entity's subscribers to the event catalogue (S.3). Nothing else writes it; the publisher states the fact and the subscriber decides who it matters to.
Usage: /team/inbox and /admin/inbox read a person's rows, unread first.
Reuse: anything a person should find waiting for them when they next look, raised from a catalogue event. Add the event (or an optional field on it) rather than writing this table from another entity.
Do not: push anything to chat or email from these rows (the inbox is a page people choose to open), count them into a badge, or write a row the subscriber did not decide on.
Columns:
- id: Primary key.
- person_id: The person the fact matters to, referencing people.id.
- kind: What kind of fact it is. Valid values: [card.completed, card.set_aside, subtask.done, leave.approved, leave.withdrawn, hire.made, deal.won, invoice.paid, idea.reacted, idea.built, idea.picked_up, claim.decided, claim.paid, idea.shipped, kudos.received, card.assigned, card.mentioned, card.commented, card.due_tomorrow, idea.set_aside]
- title: The sentence the inbox shows.
- body: A second line when the fact has one (the leave's dates, the amount).
- admin_href: Where the item opens on the admin surface.
- team_href: Where the item opens on the team surface.
- event_key: What the row dedupes on within its kind (the card, the request, the deal), so a fact announced twice lands once.
- created_at: When the fact was written to the inbox.
- subject: The card or spark the row is about, as card:<tasks.id> or idea:<ideas.id>, so the inbox can show several rows about one card as one line and a person can stop updates about it. Null for rows about anything else.
- actor_id: The person whose action raised the row, referencing people.id, so the inbox can show their face. Null for a routine's row, a decision with no one person behind it, and rows written before 2026-10-10.
Evidence: <generated line>

### company_os.notification_reads
One row is: one inbox item its person has read.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the inbox pages' Mark read, Mark all read, opening an item (S.3), and Done (TH.2).
Usage: the inbox splits a person's rows into unread and read by it.
Do not: create a row for anyone but the item's own person.
Columns:
- notification_id: The item that was read, referencing notifications.id; one read per item.
- person_id: The person who read it, referencing people.id; always the item's own person.
- read_at: When it was read.
- done_at: When the person marked the item done; null until then. Done takes an item off Needs you; read only marks it seen. Clearing it is undo.
Evidence: <generated line>

### company_os.notification_prefs
One row is: one person's choice about one kind of inbox item.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: the "What lands here" list on the inbox pages (S.3).
Usage: the subscribers skip writing a kind its person muted.
Reuse: per-person inbox preferences only. The Lark DM opt-out stays on people.lark_dm_opt_out, because that governs pushes and the inbox never pushes.
Columns:
- person_id: The person, referencing people.id.
- kind: The inbox kind. Valid values: [card.completed, card.set_aside, subtask.done, leave.approved, leave.withdrawn, hire.made, deal.won, invoice.paid, idea.reacted, idea.built, idea.picked_up, claim.decided, claim.paid, idea.shipped, kudos.received, card.assigned, card.mentioned, card.commented, card.due_tomorrow, idea.set_aside]
- muted: True when this kind should not land in the person's inbox.
- updated_at: When the choice last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.notification_mutes
One row is: one person's choice to stop inbox updates about one card or one spark.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: "Stop updates on this card" in the inbox drawer (TH.2).
Usage: the subscribers skip writing an inbox row whose subject the person muted.
Reuse: per-subject inbox choices only. A choice about a whole kind is notification_prefs; the Lark DM opt-out stays on people.lark_dm_opt_out.
Do not: write a row for anyone but the person choosing, or read it to decide anything but whether an inbox row is written.
Columns:
- person_id: The person, referencing people.id.
- subject: The card or spark muted, as card:<tasks.id> or idea:<ideas.id>.
- created_at: When the person stopped updates about it.
Evidence: <generated line>

### company_os.company_information
One row is: one general company reference fact (slug, title, category, body, tags) surfaced to the /team assistant.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: `scripts/sync-team-knowledge.ts` and admin edits; renamed from `team_knowledge` 28 Aug 2026.
Usage: the /team assistant queries it by name in literal SQL — rename coupling is real.
Evidence: rows 5 · reads 104 · inserts 5 (stamped 28 Aug 2026)

### company_os.books
One row is: one book in the publishing effort.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: publishing flows.
Usage: book tooling (176 reads).
Evidence: rows 4 · reads 176 · inserts 4 (stamped 28 Aug 2026)

### company_os.book_chapters
One row is: one chapter of one book.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: publishing flows.
Usage: book tooling.
Evidence: rows 71 · reads 36 · inserts 133 (stamped 28 Aug 2026)

### company_os.program_documents
One row is: one document attached to an AI program.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: program flows.
Usage: program surfaces (445 reads).
Evidence: rows 13 · reads 445 · inserts 13 (stamped 28 Aug 2026)

### company_os.client_status_reports
One row is: one client company's weekly status report for one ISO week — the facts it was drafted from, the page the client would see, where its run is, and whether a person released it to the client's portal.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: Z.12 (Automation Plan R4, 2026-10-09); Z.12.1 (2026-10-09). Written only by entities/client-programs: the weekly opener inserts one row per active client company and week, the client-status tick driver advances it (ADR 0015: the run's step lives in the owner's table) through gather, draft and check to ready, and the actions on the client's Weekly status page edit it or draft it again. Since Z.12.1 nothing opens an approval for it and nothing releases it: the account owner shares the draft with the client themselves, so the steps ask, release, released and rejected and the columns released_at and released_by are no longer written.
Usage: the Weekly status tab of the team client hub (read, edit, draft again); the Z.15.2 watchdog check. The client portal reads nothing from it since Z.12.1.
Reuse: the one record of a client's weekly status page. The unique (company_id, week) is the run's idempotency key (status:<company>:<week>), so a re-run of the opener opens nothing new.
Do not: store a token, hour or money figure, an assignee or a card description in facts, ai_draft or body_html; serve a row to a client from the app (the account owner shares the draft); open an approval for it; publish it to library_documents or link it from program_documents (the retired customer-status path).
Columns:
- id: Primary key.
- company_id: The client company the report is for.
- week: The ISO week the report covers, in Saigon time, as YYYY-Www (2026-W41); unique with company_id, so one report per client per week.
- step: Where the weekly run is (ADR 0015). gather, draft, check, ask and release are advanced by the tick driver; ready waits on a person's decision; released is shown in the client's portal; rejected and superseded are never shown; stopped carries its error until a person drafts again or uses the plain report. Valid values: [gather, draft, check, ask, ready, release, released, rejected, superseded, stopped]
- started_at: The run's epoch, part of every step's tick key; reset when a person drafts again, so a fresh run gets fresh ticks.
- facts: The client-safe facts the draft is written from (card titles, lanes, done dates, roadmap status and client priority), parsed through an allowlist; never a token, hour or money figure, an assignee or a description.
- ai_draft: The model's structured output exactly as returned, kept so an approver's edit can be learned from; null for a plain report or before the draft step.
- body_html: The page the client would see once released, rendered from a fixed template; an approver's edit replaces only its narrative sections.
- version: The content hash of company, week, title and body_html that the open approval names; the release goes ahead only when the approved version equals it.
- edited_by: The person who last edited the narrative before release; null when nobody did.
- edited_at: When the narrative was last edited; null when nobody did.
- error: Why the run stopped (the failed check rule or the last step's error); required when step is stopped, cleared when a person drafts again.
- released_at: When the page was released to the client's portal; set exactly when step is released.
- released_by: The person whose approval released the page.
- created_at: When the opener inserted the row.
- updated_at: When the row last changed, stamped by the writer.

### company_os.meeting_followups
One row is: one client meeting's meeting-to-actions run — where it is, the follow-up email the model drafted and the copy a person approves, who approves it, and whether it was sent.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: active
Origin: Z.13 (Automation Plan R5, 2026-10-09). Written only by entities/crm: the crm driver opens one row per ready client meeting (on conflict (meeting_id) do nothing) and advances it one step per tick (ADR 0015: the run's step lives in the owner's table); the meeting page's actions start, edit, approve and reject it. The send decides through kernel/approvals (subject meeting_followup).
Usage: the client meeting page's Actions and follow-up panel; the crm driver's due list and its 7-day expiry sweep; Settings -> Agents through the step runs it records.
Reuse: the one follow-up per meeting. Z.10 (R2, sales meetings) shares it: the first chain to open a meeting's row is the only one that can send its follow-up.
Do not: send a follow-up except from the send step after the approval of the row's current version; choose a recipient outside the company's CRM contacts; overwrite ai_subject or ai_body_md.
Columns:
- id: Primary key.
- meeting_id: The client meeting the run is for; unique, so one run and one follow-up per meeting. Deleted with the meeting.
- mode: The mode the run opened in, from the meeting-actions routine's switch (Z.17). A shadow run proposes its items and closes shadowed after the draft: it never files, asks or sends, and a later switch to live does not change it. Valid values: [shadow, live]
- step: Where the run is (ADR 0015). gather, extract, draft, ask and send are advanced by the crm driver; ready waits on the approver; sent, rejected, expired, shadowed, skipped and stopped are final until a person retries. Valid values: [gather, extract, draft, ask, ready, send, sent, rejected, expired, shadowed, skipped, stopped]
- started_at: The run's epoch, part of every step's tick key; reset by Retry, so a retried step is a new tick.
- error: Why the run stopped (the driver's give-up reason after three failed attempts); required when step is stopped.
- skip_reason: Why the run closed without doing anything (no transcript, the meeting archived); required when step is skipped.
- transcript_sha256: The SHA-256 of the transcript the run read, so a later reader can tell whether the transcript changed after the run.
- contact_ids: The company's contacts (people ids) with an email that the run gathered, the only people the follow-up may be sent to.
- commitments: Any price, date or scope Edge8 stated in the meeting, as the extractor quoted it, shown beside the draft for the approver to check.
- ai_subject: The model's draft subject, exactly as returned; never edited.
- ai_body_md: The model's draft body in Markdown, exactly as returned; never edited, so the distance to what was sent stays on record.
- subject: The subject the approver reads, edits and approves.
- body_md: The body in Markdown the approver reads, edits and approves.
- to_person_ids: The recipients (people ids), always a subset of contact_ids; matched to the attendees by exact folded name, or ticked by the approver.
- version: The content hash of from, to, subject and body that the open approval names; the send goes ahead only when the approved version equals it.
- approver_person_id: The person asked to approve: the meeting's owner when one resolves and holds crm.calls; null when any holder of crm.calls may.
- shadow_verdict: A person's verdict on a shadow run's draft: had it been live, would they have sent it. Valid values: [would_send, would_not]
- send_claimed_at: When the send step claimed the send; set before the email goes, cleared if it fails, so two attempts never send twice.
- sent_at: When the follow-up was sent; set exactly when step is sent.
- created_at: When the driver or a person opened the run.
- updated_at: When the row last changed, stamped by the house trigger.

### company_os.gallery_photos
One row is: one photo in the company gallery.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: gallery uploads.
Usage: gallery surfaces (1,178 reads).
Evidence: rows 36 · reads 1,178 · inserts 37 (stamped 28 Aug 2026)

### company_os.gallery_photo_people
One row is: one person tagged in one gallery photo.
Bucket: other · Content & knowledge
Tier: 3 support
Status: active
Origin: gallery tagging.
Usage: gallery filtering.
Evidence: rows 1 · reads 162 · inserts 1 (stamped 28 Aug 2026)

### Other · Logs, audit & telemetry

### company_os.audit_log
One row is: one audited admin action (who did what to which record).
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: written by admin mutations; append-only.
Usage: audit review (964 rows and counting).
Evidence: rows 964 · reads 269 · inserts 965 (stamped 28 Aug 2026)

### company_os.portal_assume_sessions
One row is: one assume-identity session by an admin: the client portal as one client contact, or the Team pages as one team member.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: portal assume flows (crm.assume) and team assume flows (team.assume, since 10 Oct 2026); append-only.
Usage: security review; the portal and Team guards read the session the admin's cookie names.
Evidence: rows 65 · reads 553 · inserts 65 (stamped 28 Aug 2026)
Columns:
- id: Primary key; the httpOnly assume cookie holds it.
- surface: Valid values: [portal, team]. Which view the admin is seeing as someone else: portal for a client contact (crm.assume), team for a team member (team.assume).
- company_id: FK to companies; the client company a portal session views. Null for a team session, which views one person, not a company.
- person_id: FK to people; the person whose view the admin sees.
- started_by: Email of the admin who started the session; only that admin's sign-in can use it.
- started_at: When the session started.
- expires_at: When the session stops being honoured, 30 minutes after it started.
- ended_at: When the admin ended it early; null while open.
- ended_by: Email of whoever ended it.

### company_os.application_stage_log
One row is: one logged stage transition of one application.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: ATS stage moves; append-only.
Usage: funnel analytics.
Evidence: rows 269 · reads 783 · inserts 270 (stamped 28 Aug 2026)

### company_os.task_stage_log
One row is: one logged stage move of one task.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: board moves, written by the database (tasks_stage_logs_move) for every column or sprint change of a top-level card, whoever makes it (O2.162); append-only.
Usage: cycle-time analytics (3,431 reads).
Evidence: rows 103 · reads 3,431 · inserts 103 (stamped 28 Aug 2026)

### company_os.deal_stage_log
One row is: one logged stage move of one deal.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: every deal stage change in code (board drag, detail form, bulk edit, the lead hand-off that creates a deal); append-only. Seeded once per live deal when the table was created (kind seed), so aging is measured from that moment and never guessed backwards.
Usage: the Revenue hub's Pipeline tab (aging in stage, conversion by stage) and the deal detail's stage history. Never grouped by moved_by for a figure.
Reuse: any question of the form "how long has this deal been where it is" or "how many deals passed through stage X" reads this log. The pattern is task_stage_log and application_stage_log.
Do not: infer stage history from deals.updated_at or from lifecycle_transitions (that table is company lifecycle, not deal stage).
Columns:
- id: Primary key.
- deal_id: FK to deals; the deal that moved.
- from_stage_id: FK to pipeline_stages; the stage the deal left (null when the deal was created into to_stage_id).
- to_stage_id: FK to pipeline_stages; the stage the deal entered.
- kind: What produced the row. Valid values: [move, create, seed]
- moved_at: When the deal entered to_stage_id; aging in stage is measured from the latest row per deal.
- moved_by: Audit label of the admin or routine that moved the deal; never used for a metric.
- note: Free-text note on the move, e.g. the seed marker or the bulk edit that produced it.
Evidence: rows 0 · reads 0 · inserts 0 (created 13 Sep 2026)

### company_os.revenue_targets
One row is: one company-level target for one metric in one period.
Bucket: master · Reference & rules
Tier: 3 support
Status: active
Origin: set by an admin on the Revenue hub's Overview (Targets card); one row per metric and period, upserted.
Usage: the Revenue hub's tiles show the period's figure against it ("vs target"). The figure is the company's, never a person's: there is no owner column and none may be added.
Reuse: any "are we on plan" question on the hub reads this. Do not put a target in key_results (OKRs are objectives with check-ins, not the tile comparison) or in a constant in code.
Do not: add a per-person target; the CEO rule is that no metric describes a person.
Columns:
- id: Primary key.
- metric: Which figure the target is for. Valid values: [won_usd, invoiced_usd, inquiries, meetings]
- period_kind: The period the target covers. Valid values: [month, quarter, year]
- period_start: First day of the period.
- amount: The target: whole USD for money metrics, a count otherwise.
- note: Why this number, in a sentence.
- created_by: Audit label of the admin who set it; never used for a metric.
- created_at: When the target was first set.
- updated_at: When the target was last changed.
Evidence: rows 0 · reads 0 · inserts 0 (created 13 Sep 2026)

### company_os.revenue_snapshots
One row is: one nightly reading of the revenue figures.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the revenue-snapshot cron (00:30 UTC) upserts one row per day from the same aggregates the hub renders.
Usage: the Pipeline tab's "open pipeline over time" chart; history starts at the first row and the chart says so.
Reuse: any "how has X moved over weeks" question about pipeline, receivables or inquiries reads this rather than re-deriving from deals.updated_at.
Do not: backfill it from guesses; a reading is what the figures were that night.
Columns:
- id: Primary key.
- taken_on: The day the reading is for (UTC); one row per day, the routine upserts.
- open_deals: Open, unarchived deals at the time.
- open_usd_cents: Their USD value.
- open_weighted_usd_cents: Their USD value weighted by probability.
- won_mtd_usd_cents: USD won so far in the calendar month of taken_on.
- receivable_cents: Open invoice balance at the time.
- overdue_cents: Of which past due.
- inquiries_30d: Inquiries received in the 30 days before taken_on.
- by_stage: JSON array of {stage, count, usd} at the time, for a stacked history later.
- cash_90d_cents: Expected cash over the 90 days after taken_on: invoice balances already due, plus the recurring run rate repeated for three months, plus open deals expected to close in the window weighted by probability.
- created_at: When the row was written.
Evidence: rows 0 · reads 0 · inserts 0 (created 13 Sep 2026)

### company_os.account_health_snapshots
One row is: one nightly health reading of one client account.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the account-health cron (19:30 UTC) upserts one row per current client per day, from four company-level signals: days since the last meeting, overdue invoices, roadmap moves in the last 30 days and days since the last portal sign-in.
Usage: the Revenue "Accounts needing attention" screen lists each account's latest reading, lowest score first.
Reuse: any "how healthy is this client, and how has that moved" question reads this rather than re-deriving from meetings and invoices.
Do not: add a person column or slice a reading by owner; the reading describes the account, never a person. Do not backfill it from guesses; a reading is what the signals were that night.
Columns:
- id: Primary key.
- company_id: The client account, referencing companies.id; deleting the company deletes its readings.
- taken_on: The business day (Saigon calendar) the reading is for; one row per company per day, the routine upserts.
- signals: The inputs the score was computed from, as JSON: daysSinceMeeting, neverMet, overdueInvoices, roadmapMoves30d, portalSignInDays, portalNeverSignedIn. A null signal could not be computed and cost the score nothing.
- score: Health from 0 to 100, higher is healthier; computed by crm's scoreHealth from the signals.
- created_at: When the row was written.
Evidence: rows 0 · reads 0 · inserts 0 (created 25 Sep 2026)

### company_os.lifecycle_transitions
One row is: one logged lifecycle change of a person (candidate to hire, active to alumni).
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: people lifecycle flows; append-only.
Usage: people history (1,222 reads).
Evidence: rows 70 · reads 1,222 · inserts 104 (stamped 28 Aug 2026)

### company_os.kr_logs
One row is: one progress log entry on one key result.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: OKR check-ins; append-only.
Usage: KR history.
Evidence: rows 6 · reads 15 · inserts 6 (stamped 28 Aug 2026)

### htt.sync_runs
One row is: one run of the nightly GitHub sync with its outcome.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the sync job; append-only.
Usage: sync health monitoring (613 runs).
Evidence: rows 613 · reads 623 · inserts 613 (stamped 28 Aug 2026)

### company_os.routine_runs
One row is: one execution of one scheduled routine (a Vercel cron or a Mac mini launchd job) with its outcome, result and AI token usage.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: kernel/audit/routine-runs.ts (withRoutineRun wraps every Vercel cron handler) and scripts/routine-run-record.mjs (Mac mini launchd jobs). Append-only; nothing else writes it.
Usage: Settings → Agents (list and per-routine run history). Kernel-owned so any host can write it through the kernel helper.
Reuse: any new scheduled routine records its runs here through withRoutineRun (Vercel) or routine-run-record.mjs (Mac mini). Do not add a sibling per routine.
Do not: use for user-facing audit of admin actions (that is audit_log) or for the HTT GitHub sync's own counters (htt.sync_runs keeps those; the wrapper records the same run at the routine grain).
Columns:
- routine_id: Stable routine key: the cron path for Vercel routines (e.g. /api/cron/probation-reviews/) or mac-mini:<job> for launchd jobs.
- host: Where the run executed. Valid values: [vercel, mac-mini]
- status: Outcome. running until finished_at is set; skipped when the routine returned a skipped reason (missing config, nothing due). Valid values: [running, ok, skipped, error]
- started_at: When the run began.
- finished_at: When the run ended; null while running or if the process died.
- duration_ms: finished_at minus started_at in milliseconds.
- summary: One human line describing what the run did, derived from its result.
- result: The JSON body the routine returned (its own counters and notes).
- error: Error message when status is error.
- log: Captured log lines for the run, newline separated (Mac mini jobs paste their output here).
- ai_calls: Number of model calls made during the run.
- ai_input_tokens: Sum of input tokens across the run's model calls.
- ai_output_tokens: Sum of output tokens across the run's model calls.
- ai_cache_read_tokens: Sum of prompt-cache read tokens across the run's model calls.
- ai_cache_write_tokens: Sum of prompt-cache write tokens across the run's model calls.
- created_at: Row insert time.
Evidence: rows 0 · reads 0 · inserts 0 (stamped 5 Sep 2026)

### company_os.routine_config
One row is: one scheduled routine's switch — live, shadow or paused, and why it was paused; a routine with no row is live.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: Y.7 (Automation Plan, Stage 1). Read by withRoutineRun (kernel/audit/routine-runs.ts) on every scheduled tick.
Usage: pause a routine without a deploy; a paused routine records a skipped run that names the reason. Put a routine that declares shadow support into shadow, where it runs and records what it would have done without acting (Z.17).
Reuse: the one switch per routine. The approver of a routine is the holder of its RBAC role (Settings -> Access), not a column here.
Do not: add an approver or override column; grant it to the chat agents' roles.
Columns:
- routine_id: The routine's id, the cron path vercel.json schedules it on (e.g. /api/cron/payment-run/); the same string routine_runs.routine_id holds.
- mode: Valid values: [live, paused, shadow]. paused makes withRoutineRun record a skipped run naming paused_reason instead of doing the work; shadow runs the work as a routine_runs row with mode shadow and records each outward effect in automation_effects instead of acting (Z.17).
- paused_reason: Why the routine is paused, in a sentence; required while mode is paused, and copied into each skipped run's reason.
- updated_by: The person who last set the switch; null when set by a migration or a script.
- updated_at: When the switch was last set.

### company_os.event_deliveries
One row is: one subscriber's run of one published event — which event, which entity, whether it succeeded and why not; never the payload.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: Y.86 (decision Y.83). Written by kernel/events/bus.ts after each handler, its only writer. Append-only.
Usage: the watchdog (Z.15.7) checks every published event reached every subscriber; a dropped effect shows without reading audit_log.
Reuse: the one record of event delivery. Failures are also audited, as before.
Do not: store the payload; let a failed write fail the publisher.
Columns:
- id: Primary key.
- event_name: The event's catalogue name (kernel/events/catalogue.ts), e.g. board.card.completed.
- event_id: One id per publish call, shared by every subscriber's row for it, so the rows of one event group together.
- subscriber: The entity whose handler ran (the name it subscribed under).
- ok: True when the handler returned; false when it threw.
- error: The handler's error message when ok is false; null otherwise.
- duration_ms: Milliseconds the handler took.
- delivered_at: When the handler finished (row insert time).

### company_os.event_outbox
One row is: one bus event a database transaction recorded, waiting to be published (or published) after that transaction committed.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: Z.9 (decision 13, plan G9). Written inside RPCs that record a fact and its event together, first company_os.record_application_decision (candidate.hired); published and marked by kernel/events.
Usage: makes an event follow its write exactly once: never announced for a write that rolled back, never lost when the process dies between the write and the publish.
Reuse: any event whose fact is written by an RPC. Events published from application code after a write keep publishing directly.
Do not: store personal data in payload (ids only, as the catalogue's payloads are); delete rows to republish.
Columns:
- id: Primary key.
- event_name: The event's catalogue name (kernel/events/catalogue.ts), e.g. candidate.hired.
- dedupe_key: What makes the event one fact, e.g. the application id for candidate.hired; unique with event_name.
- payload: The event's payload as the catalogue defines it.
- created_at: When the transaction recorded it.
- claimed_at: When a publisher last claimed it; a claim older than a few minutes may be taken again.
- attempts: How many times it has been claimed for publishing.
- published_at: When it was published; null while pending.
- last_error: Why the last publish failed; null otherwise.

### company_os.automation_effects
One row is: one external effect a routine claimed before acting, of a kind the provider cannot dedupe (a Lark post, a publish, an outbound webhook), and what became of it; or, from a run in shadow mode, one it would have made.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: Z.1 (plan B3, narrowed by decision Y.82). Claimed through company_os.claim_effect; written by kernel/audit/effects.ts.
Usage: makes a Lark post, publish or webhook at-most-once across retries; the reaper turns a claim its run left behind into unknown for a person to decide. In a shadow run it records what the effect would have been instead (Z.17).
Reuse: the one ledger for provider-undedupable effects. Email keeps its domain claims and the Resend key; database effects keep their RPC claims.
Do not: record emails or database writes here; store a message body or personal data in detail.
Columns:
- id: Primary key.
- key: The effect's idempotency key, <entity>:<effect>:<subject>[:<period>]; unique, so an effect is claimed once. A shadow row's key is shadow:<key>, so it never occupies the live key.
- routine_id: The routine that claimed it (a routine_runs routine id).
- run_id: The run that last claimed it; null when that run row is gone.
- kind: Valid values: [lark, publish, webhook]. Email and database effects keep their own claims (decision Y.82).
- status: Valid values: [claimed, done, released, unknown, shadow]. claimed while the effect is under way; done with its provider reference; released when the code saw it fail (claimable again); unknown when its run ended without saying, for a person to decide; shadow when a run in shadow mode recorded it instead of acting (nothing was sent).
- attempt: How many times the key has been claimed; a released key claimed again counts up.
- claimed_at: When the latest claim was made.
- done_at: When it was marked done; null otherwise.
- provider_ref: The provider's reference for the effect (a Lark message id, a published URL); null when the provider gives none.
- detail: Small facts about the effect (a target, a count, a payload hash); never a message body or personal data.
- summary: One line, at most 500 characters, saying what the effect carried and where (e.g. Lark DM to the revenue approver: proposal ready to review); required on a shadow row, where it is the record of what would have been sent. Never a message body.

### company_os.notification_queue
One row is: one notice the notification router did not send at once, either held through quiet hours or waiting for its recipient's morning digest, and what became of it.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: Z.7 (Automation Plan B1/D, notification router v1). Written only by kernel/messaging/router.ts: notify() queues a digest kind, or an immediate kind that lands in quiet hours (Asia/Ho_Chi_Minh business time) and is not urgent; the morning flush routine sends what is due through the effect ledger and marks each row.
Usage: lets a notice wait for the next working window without being lost, and lets digest kinds reach a person as one message per working morning. Every send it makes still claims its key in automation_effects first, so a retried flush never sends twice.
Reuse: the one queue for deferred Lark notices. The in-app inbox (company_os.notifications) is a separate page a person chooses to open and is never pushed from here.
Do not: queue a message carrying a sign-in link (a credential); write rows from anywhere but the router; delete rows to resend (a released effect key is how a send is retried).
Columns:
- id: Primary key.
- kind: The router kind that queued it (the registry in kernel/messaging/router.ts), e.g. ops.qbo-token-expiring.
- channel: Valid values: [lark_dm, lark_chat, email]. How it is delivered: a Lark direct message, a post to a Lark group chat, or an email.
- recipient: Who receives it: an email address for lark_dm and email, or the chat's name (ops, revenue, product, eo, coaching) for lark_chat.
- person_id: The recipient's person, referencing people.id, when the address resolves to one; null for a group chat or an address with no person.
- subject: One line saying what the notice is about; the digest lists it, and the log's subject comes from it.
- message: The notice itself as JSON: {"text": "..."} for a text message or {"card": {...}} for a Lark card.
- urgency: Valid values: [normal, urgent]. What the caller asked for; an urgent notice is never held for quiet hours.
- reason: Valid values: [digest, held]. digest when its kind is delivered in the morning digest; held when an immediate kind landed in quiet hours.
- dedupe_key: The caller's idempotency key for the notice; unique, so the same notice queued twice is one row. A held row is sent under this key in automation_effects.
- deliver_after: The earliest moment it may be sent: the start of the next working window for a held row, the next working morning for a digest row.
- status: Valid values: [queued, sent, skipped, failed]. queued until the flush handles it; sent when it was delivered; skipped when delivery was declined on purpose (the recipient opted out of Lark DMs, or the chat is not configured); failed when the flush gave up after repeated failures.
- attempts: How many times the flush has tried to send it.
- sent_at: When it was delivered; set exactly when status is sent.
- carried_by: The automation_effects key of the send that delivered it: its own dedupe key for a held row, the digest's key (messaging:digest:<recipient>:<date>) for a digest row.
- error: Why the last attempt failed or was skipped; null otherwise.
- created_at: When notify() queued it.

### company_os.ai_calls
One row is: one model call made through the kernel/ai gateway — its site, data class, provider, model, tokens, latency and outcome, never its prompt or completion.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: kernel/ai/gateway.ts through kernel/ai/calls.ts, its only writer (Z.6). Append-only.
Usage: the per-call baseline for model routing (plan Part C): cost per feature, latency, and the before-and-after of a model change. Kernel-owned so every entity's calls land in one place.
Reuse: every model call goes through the gateway and gets its row here; routine_runs keeps its per-run token sums alongside. Do not add a per-feature usage table.
Do not: store prompt or completion text, or anything personal; the input is kept only as a hash. Do not relax a route by editing class: the rule lives in kernel/ai/routing.ts.
Columns:
- id: Primary key.
- created_at: When the call finished (row insert time).
- site: The call site name, the same string logAiUsage logs and modelFor keys its env override off (e.g. resume-screen, writer-letter-gather).
- class: The data class the call site declared at call time. Valid values: [S, C, B, A]. S sensitive (official Anthropic API only), C confidential, B internal output, A public output. The routing rule lives in kernel/ai/routing.ts, not here.
- provider: The host that served the call. Valid values: [anthropic, openrouter, google, vercel]. anthropic is api.anthropic.com; google is the Gemini image API; vercel is Vercel's AI Gateway, which serves the Academy's narration voice.
- model: The model id sent on the request, in the provider's own spelling.
- input_tokens: Uncached input tokens from the response usage; null when the call failed before a response.
- output_tokens: Output tokens (thinking included) from the response usage; null when the call failed before a response.
- cache_read_tokens: Prompt-cache read tokens from the response usage; null when the provider reports none.
- cache_write_tokens: Prompt-cache write tokens from the response usage; null when the provider reports none.
- cost_usd: Cost in USD as the provider reported it (OpenRouter returns usage.cost); null until the versioned price table prices the tokens.
- latency_ms: Wall-clock milliseconds from request to response (or to the error), measured by the gateway.
- prompt_version: The call site's prompt version constant, bumped when its prompt changes, so an eval can tell prompt changes from model changes.
- input_hash: sha256 (hex) of the request's messages; matches identical inputs without storing them.
- run_id: The routine_runs row the call ran under; null until the run handle (triggerRoutine) lands.
- ok: True when the provider returned usable output; false on an error, a refusal or a max_tokens cut-off.
- error_kind: Why ok is false. Valid values: [refusal, max_tokens, timeout, connection, rate_limit, api_error, unknown]. Null when ok.
Evidence: rows 0 · reads 0 · inserts 0 (stamped 28 Sep 2026)

### company_os.mcp_tool_calls
One row is: one tool call made through the Edge8 connector (edge8.ai/api/mcp) by one person from one app, read or write, with what it was asked for by id and how it ended, never what it returned.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: entities/mcp, its only writer (OC.0), one row per tools/call the endpoint answers, refusals included. Append-only: the app role may insert and select, never update or delete.
Usage: Connector activity in Settings → Agents, and the answer to "what did this app read or do, for whom, and when" after the fact. The plan's measures (people using each office's tools) count these rows.
Reuse: every connector tool call lands here; a new office's tools need no table of their own. Writes still leave their audit_log row through the command they run.
Do not: store a tool's output, a message body, a note or any free text the person typed; subject_ids holds record ids only. Do not use it for the in-app assistants, whose turns live in assistant_conversations.
Columns:
- id: Primary key.
- created_at: When the call was answered (row insert time).
- person_id: The person the connector token belongs to, the person the call ran as, referencing people.id.
- client_id: The OAuth client (the app: Claude, ChatGPT, Grok, Cursor) the token was issued to, as Supabase Auth names it.
- office: The office filter the connection was made with (edge8.ai/api/mcp?office=…); null when none.
- tool: The tool's name as tools/list gives it (e.g. my_leave, decide_leave).
- subject_ids: The record ids the call named in its input (a leave request, a claim, a person), in the order given; empty when it named none. Ids only, never names or text.
- result_count: How many records the call returned; null for a write or a call that returned none by its nature.
- outcome: How the call ended. Valid values: [ok, refused, planned, invalid, error]. refused means the person lacks the tool's permission or the record is outside their reach; planned means the write was held as a planned action; invalid means the input failed validation.
- planned_action_id: The mcp_planned_actions row the call created, when outcome is planned.
- latency_ms: Wall-clock milliseconds from receiving the call to answering it.

### company_os.mcp_planned_actions
One row is: one high-risk write a person asked for through the Edge8 connector (an approval, a payment run, an email, a candidate rejection or message, a deal closed), held for a short time so a person can cancel it, then run by itself as the person who asked.
Bucket: transactional · People operations
Tier: 3 support
Status: active
Origin: entities/mcp (OC.0). A held tool inserts the row with the exact change; the planned-actions routine runs each due row once, through the same command the page runs; the cancel page on edge8.ai (browser sign-in only, never the connector token) cancels one. Nothing else writes it.
Usage: the routine's queue of due actions, the cancel page, and the notice the person and the Admin office receive when an action is planned. Every row stays as the record of what was asked, when it ran, or who stopped it.
Reuse: every connector write that must wait for a chance to intervene goes through this table with a new tool name, rather than its own hold.
Do not: treat it as the domain record (the leave row, the claim, the email stays the truth about itself); run a row from anywhere but the routine; let the connector's token change, cancel or hurry a row.
Columns:
- id: Primary key.
- created_at: When the action was planned.
- updated_at: When the row last changed; maintained by a trigger.
- person_id: The person who asked, and the person the action runs as, referencing people.id.
- client_id: The OAuth client (the app) that asked, as Supabase Auth names it.
- tool: The connector tool that planned it (e.g. decide_leave, send_email); the routine runs that tool's command.
- summary: The one line the notice and the cancel page show, e.g. Approve Minh's annual leave, 22 to 24 Dec (3 days). At most 500 characters.
- change: The exact, already validated input the command will run with. Fixed once planned: the routine runs what is here and nothing else.
- run_at: When the action runs if nobody cancels it: the planning time plus the tool's hold.
- state: Where the action stands. Valid values: [planned, running, done, cancelled, failed]. running is set by the routine's claim, so a row runs at most once.
- cancelled_by: Who cancelled it, referencing people.id; set with cancelled_at.
- cancelled_at: When it was cancelled.
- cancel_reason: The note the person who cancelled gave, when they gave one.
- started_at: When the routine claimed it.
- finished_at: When the command answered, done or failed.
- result: What the command answered when it succeeded (the ids it wrote), never a message body.
- error: Why the command refused or failed, when state is failed.

### company_os.sync_packets
One row is: one integration sync packet record.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: integration jobs.
Usage: sync debugging. TODO(owner): confirm which integrations still write here.
Evidence: rows 3 · reads 117 · inserts 4 (stamped 28 Aug 2026)

### company_os.assistant_conversations
One row is: one conversation session with an in-app AI assistant.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: assistant runtime.
Usage: assistant history views.
Evidence: rows 30 · reads 370 · inserts 34 (stamped 28 Aug 2026)

### company_os.coaching_trends
One row is: one derived trend summary over coaching data — rebuildable.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: derivation job.
Usage: coaching dashboards.
Evidence: rows 5 · reads 250 · inserts 5 (stamped 28 Aug 2026)

### company_os.coaching_mirrors
One row is: one AI brief on one coach's own coaching in one quarter, rebuildable.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the coach mirror's "Write my brief" on /team/coaching/mirror (Coaching Mirror, Build 4).
Usage: the coach mirror page, private to the coach and Super Admin.
Do not: show one coach's brief to another coach; the read is gated in code to the coach themself and coaching.everyone.
Evidence: new 30 Oct 2026

### company_os.idea_trend_reports
One row is: one derived report of the themes across the team's sparks, made by Claude — rebuildable.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the idea-themes routine each morning (W.189; before 8 Oct 2026 the weekly ideas digest wrote plain sentences).
Usage: the newest row: "What the team keeps raising" on /team/ideas and the Innovation cockpit's "Trends across ideas" card.
Do not: rank people by the themes they appear in; a theme is ordered by how many different people raised it. themes is an array of {kind, title, gist, ideaIds, relatedIds, repeats} since W.189 and of strings before; readers go through entities/ideas/lib/themes.ts, which reads both.
Evidence: rows 1 · reads 13 · inserts 1 (stamped 28 Aug 2026)

### company_os.marketing_recaps
One row is: one derived, rebuildable monthly marketing recap with Claude content suggestions.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the monthly marketing-recap cron.
Usage: the Content recommendations page (/admin/revenue/marketing/recaps) and the monthly Lark post.

### company_os.social_daily_metrics
One row is: one channel's page-level social analytics for one day (LinkedIn or Facebook), mirrored from the platform's export.
Bucket: other · Marketing & content execution
Tier: 3 support
Status: active
Origin: the Import social analytics button on /admin/revenue/marketing, from LinkedIn's Content export or Meta Business Suite's post-level export (`entities/campaigns/lib/social-import`), under the brand whose page it is (the brands in `entities/campaigns/lib/social-brands.ts`). The platform is the system of record; a re-import overwrites the days it covers. No API sync writes it yet.
Usage: the Marketing page's social figures and the monthly marketing recap.
Reuse: any page-level social reach or engagement by day. A future API sync writes here too, keyed the same way.
Do not: store per-post figures here (use `social_post_metrics`); delete rows (the app role has no delete grant).
Columns:
- id: Primary key.
- brand_id: FK to brands; the brand whose page the figures are for. Unique with channel and day.
- channel: The platform the figures come from. Valid values: [linkedin, facebook]
- day: The day the figures cover, in UTC as the platform reports it. Unique per channel; a re-import overwrites it.
- impressions: Times the page's posts were shown that day, organic and sponsored together.
- unique_impressions: Distinct members who saw the page's posts that day (LinkedIn reports organic only).
- clicks: Clicks on the page's posts that day, organic and sponsored together.
- reactions: Reactions (likes and the rest) on the page's posts that day.
- comments: Comments on the page's posts that day.
- reposts: Reposts or shares of the page's posts that day.
- synced_at: When this row was last written by an import.
- synced_by: FK to people; the person whose import last wrote this row.

### company_os.social_post_metrics
One row is: one post on LinkedIn or Facebook with its latest analytics, mirrored from the platform's export.
Bucket: other · Marketing & content execution
Tier: 3 support
Status: active
Origin: the Import social analytics button on /admin/revenue/marketing (`entities/campaigns/lib/social-import`). Figures are a snapshot that keeps growing, so an import replaces a row only from an export whose `as_of` is the same or later. `content_id` is set by the matcher or by a person's link; a later import keeps a link already set and tries the matcher again on a post still unlinked.
Usage: the Marketing page's top posts, and reading a calendar entry's real reach.
Reuse: per-post social reach and engagement, joined to `marketing_content` through `content_id`. A future API sync writes here too, keyed by (channel, external_id).
Do not: add a second per-post metrics table for another channel (extend `channel`); store the author's name (the export's "posted by" is not kept).
Columns:
- id: Primary key.
- brand_id: FK to brands; the brand whose page the post is on.
- channel: The platform the post is on. Valid values: [linkedin, facebook]
- external_id: The platform's id for the post (the LinkedIn activity number, the Facebook post id). Unique per channel.
- url: The post's link on the platform, as the export gives it.
- kind: Whether this is our content or a job post the platform publishes from a listing; job posts are never matched to marketing_content. Valid values: [post, job]
- body: The post text as the export gives it, used to match the post to marketing_content.
- posted_on: The day the post was published, as the platform reports it.
- impressions: Times the post was shown (LinkedIn impressions, Facebook views) as of as_of.
- unique_impressions: Distinct people the post reached (Facebook reach) as of as_of. Null when the export does not report it.
- clicks: Clicks on the post as of as_of.
- reactions: Reactions on the post as of as_of.
- comments: Comments on the post as of as_of.
- reposts: Reposts or shares of the post as of as_of.
- as_of: The last day the export these figures came from covers. An import replaces the figures only from an export at least this recent.
- content_id: FK to marketing_content; our planned post this one is. Null until matched, and always null for job posts.
- synced_at: When this row was last written by an import.
- synced_by: FK to people; the person whose import last wrote this row.

### htt.project_summaries
One row is: one generated summary of a tracked project — rebuildable.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: active
Origin: the regenerate-summary job.
Usage: tracker reporting.
Evidence: rows 38 · reads 56 · inserts 42 (stamped 28 Aug 2026)

### Other · System config & plumbing

### company_os.access_codes
One row is: one gated content scope's current shared access code (the private library, a client's scope documents).
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: Workspace → Access codes (any admin) through kernel/identity/access-codes.ts. Nothing else writes it.
Usage: the unlock server actions read a scope's code on every attempt through resolveAccessCode, falling back to the scope's env var while no row exists, so a change takes effect with no deploy.
Reuse: any new code-gated content scope stores its code here under its access-gate scope string. Do not add an env var per scope.
Do not: store credentials, API keys or anything that identifies a person; hash the code (the super admin reads it back to send to a client); log the code or copy it into audit_log; read it from the assistant (RLS on, no policies, revoked from the chatbot roles).
Columns:
- scope: The access-gate scope the code unlocks, the same string signGate and verifyGate take (e.g. private-library). Primary key: one current code per scope.
- code: The shared code a visitor types, in plain text so a super admin can read it back to send to a client.
- updated_at: When the code was last set.
- updated_by: Email of the super admin who last set the code.
Evidence: rows 0 · reads 0 · inserts 0 (stamped 19 Sep 2026)

### company_os.qbo_connection
One row is: one QuickBooks OAuth connection with live access and refresh tokens.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: QBO connect flow.
Usage: the QBO sync reads it. Holds live credentials — RLS lockdown is mandatory; never widen read access.
Evidence: rows 2 · reads 164 · inserts 2 (stamped 28 Aug 2026)

### company_os.lark_user_connections
One row is: one team member's connected Lark account, with the live user access and refresh tokens.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: the coach's Connect Lark button on their coaching page (OAuth), from 9 Oct 2026.
Usage: the coaching minutes cron reads it to search and export that person's own 1-1 recordings, which the Edge8 tenant app cannot list or read. Holds live credentials — RLS lockdown is mandatory; never widen read access.
Reuse: the one place a person's Lark user token lives. Do not put user tokens in env vars or on team_members.

### company_os.integration_sources
One row is: one configured external integration source.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: integration setup.
Usage: sync jobs read their config here.
Evidence: rows 10 · reads 144 · inserts 10 (stamped 28 Aug 2026)

### company_os.admins
One row is: one admin of the console, with the person behind it, who granted it, and whether they may see sensitive data (`can_view_sensitive`, the Super Admin level).
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: Settings → Admins (`entities/company-os/routes/admin/(dashboard)/settings/admins`), through `kernel/identity/writes.ts` (`insertAdmins`, `updateAdmins`); every write lands in `audit_log`.
Usage: `isAdminEmail` in `kernel/identity/admin-auth.ts` on every admin request (3,367 reads).
Reuse: **this is the only register of admins.** The `ADMIN_ALLOWLIST` env var is bootstrap for a fresh deployment with no rows and nothing more: an env admin has no `person_id`, no audit row and no Super Admin level (B.28, 3 Oct 2026: an admin with no identity behind him). Never grant admin by SQL insert or by editing the env; use the screen, and empty the allowlist once rows exist.
Evidence: rows 6 · reads 3,367 · inserts 8 (stamped 3 Oct 2026)

### company_os.access_roles
One row is: one role a person can hold — a named bundle of permissions (Team member, Manager, Revenue, Admin) — either granted by a person or implied by a fact the data already records (ADR 0013).
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: seeded by migration 20261006150000_access_tables with the ten roles that reproduce today's access; later roles, such as a one-person role for a single duty, are created in Settings → Access (AC.17) through `kernel/identity/writes.ts`.
Usage: the access resolver in `kernel/identity` (AC.4) reads it on every signed-in request.
Reuse: the only register of access roles. A job role the company sells hours of is `capacity_roles`; a seat in the org chart is `positions`; a contact's role at a client is `person_companies.role`. None of those decide what anyone may see.
Do not: delete a role (archive it); grant a role by SQL insert (use Settings → Access); or create a role per person where an existing bundle fits.
Columns:
- id: Primary key.
- key: The role's stable key, which code and declarations name (team-member, finance); lower-case words joined by hyphens, unique.
- name: The role's name as Settings → Access shows it.
- description: One sentence saying what holding the role means.
- kind: Whether a person is given the role (granted) or holds it because of a fact about them, such as employment type or having direct reports (implied). Valid values: [granted, implied]
- created_at: When the role was created.
- archived_at: When the role was retired. Null while it is live; an archived role grants nothing.
- archived_by: The person (company_os.people) who retired it; null while it is live or when a migration retired it.

### company_os.access_role_permissions
One row is: one permission one role holds, with how far it reaches (own, team, clients, all).
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: `npm run access:sync` (AC.4), which inserts each declared permission's default holders the first time that pair is ever seen, and Settings → Access (AC.17), which adds and revokes pairs. Both through `kernel/identity/writes.ts`.
Usage: the access resolver (AC.4) unions a person's roles' live rows into the permissions they hold on each request.
Reuse: the only record of what a role may do. The permissions themselves are declared in code, in each entity's `permissions.ts`; this table holds which role has which.
Do not: delete a row (revoke it, so the sync never re-adds a pair someone removed on purpose); store a permission key no entity declares (it grants nothing and check:access reports it); or give a person a permission directly (make a one-person role).
Columns:
- id: Primary key.
- role_id: The role (company_os.access_roles) that holds the permission.
- permission: The permission's key as an entity declares it (boards.open, team.enter): owner, a dot, and a name.
- scope: How far the permission reaches for a holder of this role. Valid values: [own, team, clients, all]
- created_at: When the role was given the permission.
- created_by: The person (company_os.people) who added it in Settings → Access; null when the sync added it from the declared defaults.
- revoked_at: When the role lost the permission. Null while it holds it; a revoked pair is kept so the sync never adds it back.
- revoked_by: The person (company_os.people) who revoked it; null while it is live.

### company_os.access_role_assignments
One row is: one person holding one granted role, with who granted it and why. Grants have no end date: one ends when it is revoked or when the person leaves the team.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: Settings → Access (AC.17) and the team invite's Roles field (AC.18), through `kernel/identity/writes.ts`; every write also lands in `audit_log`. Admin and Super Admin are read from `company_os.admins` until AC.20 folds that table in.
Usage: the access resolver (AC.4) reads a person's live assignments on every signed-in request.
Reuse: the only record of granted roles. An implied role (Team member, Contractor, Manager, Coach, Hiring manager, Client user) is never assigned: it follows the fact that implies it.
Do not: delete a row (revoke it); assign an implied role; grant by SQL insert; or add an end date — access ends with the person's team status, the same way for every kind of member.
Columns:
- id: Primary key.
- person_id: The person (company_os.people) who holds the role.
- role_id: The granted role (company_os.access_roles) they hold.
- granted_by: The person (company_os.people) who granted it; null only for a row a migration wrote while folding an older register in.
- reason: Why the role was granted, in the granter's words; required.
- created_at: When the role was granted.
- revoked_at: When the grant was revoked. Null while it is live.
- revoked_by: The person (company_os.people) who revoked it; null while it is live.
- revoke_reason: Why the grant was revoked; set exactly when revoked_at is.

### company_os.join_links
One row is: one join link — a link an admin made and shared, addressed to nobody, through which anyone with an email at one of its domains may join the team as an employee holding no roles, until it expires, is revoked or reaches its cap (ADR 0038).
Bucket: other · System config & plumbing
Tier: 3 support
Status: waiting
Origin: Settings → Access → Invitations, through the company-os entity's join-link actions (create, revoke), and the public finishing step, which claims a use through company_os.claim_join_link_use and hands it back through company_os.release_join_link_use when the join then fails. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: the Join links card on the Invitations tab, and `requireJoinLink(token)` on the two public join steps, which finds a link by the hash of its token.
Reuse: the only record of a join link. The people who joined through one are on company_os.join_link_joiners.
Do not: store the token itself, anywhere (only its SHA-256 hash; a lost link is revoked and replaced); raise use_count except through claim_join_link_use; lower it when a joiner is removed (a removal frees nothing on the cap); or loosen the expiry, domain or cap checks without the privacy-boundaries review ADR 0038 asks for.
Columns:
- id: Primary key.
- token_hash: SHA-256 of the link's token, as 64 lower-case hex characters; unique. The token itself is shown once, when the link is made, and never stored.
- label: The admin's name for the link, so links and the joiners who came through them can be told apart.
- employment_type: The employment type its joiners take on their team membership. Valid values: [full_time, part_time, intern, contract]
- allowed_domains: The email domains allowed to join through it, lower-case, at least one.
- expires_at: When it stops working; never more than 30 days after created_at.
- cap: How many people it may admit at most; null for no cap.
- use_count: How many uses have been claimed; never above cap. A failed join hands its use back; removing a joiner does not.
- created_by: The admin (company_os.people) who made it.
- created_at: When it was made.
- revoked_at: When it was revoked; null while it is not.
- revoked_by: The admin (company_os.people) who revoked it; set exactly when revoked_at is.
Evidence: <generated line>

### company_os.join_link_joiners
One row is: one joiner — one person who verified their email through a join link and joined the team — and how an admin settled them.
Bucket: other · System config & plumbing
Tier: 3 support
Status: waiting
Origin: the public finishing step writes the row when it creates the joiner; Confirm and Remove on the Invitations tab stamp it. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: the Joined by link card on the Invitations tab (rows neither confirmed nor removed), and the tab's count.
Reuse: the trail of who joined through which link and who settled them. The team membership itself is company_os.team_members; this row outlives it when Remove deletes it.
Do not: delete a row (stamp it removed); confirm a removed joiner or remove a confirmed one (a confirmed employee leaves through their team record like anyone else).
Columns:
- id: Primary key.
- link_id: The join link (company_os.join_links) they joined through.
- person_id: The person (company_os.people) who joined.
- team_member_id: The team membership (company_os.team_members) the join created; null once Remove has deleted it.
- joined_at: When they verified their email and joined.
- confirmed_at: When an admin confirmed them as current staff; null until then.
- confirmed_by: The admin (company_os.people) who confirmed them; set exactly when confirmed_at is.
- removed_at: When an admin removed them; null unless removed.
- removed_by: The admin (company_os.people) who removed them; set exactly when removed_at is.
- remove_reason: Why they were removed, in the admin's words; set exactly when removed_at is.
Evidence: <generated line>

### company_os.portal_members
One row is: one person's membership and role in the portal.
Bucket: other · System config & plumbing
Tier: 3 support
Status: active
Origin: portal administration.
Usage: access control (977 reads).
Evidence: rows 15 · reads 977 · inserts 15 (stamped 28 Aug 2026)

### company_os.sales_profiles
One row is: one company's way of selling on one pipeline — its kinds of sale, stages, what each stage asks for, sources, lost reasons, follow-ups and own fields — held as one document so none of it lives in code.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer: starting a pipeline makes it in crm and keeps its profile here, and a save goes over the version its editor opened. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: every Sales read, inside the Sales entity.
Reuse: how a company sells. The pipeline and its stages, as deals move through them, are pipelines and pipeline_stages.
Do not: write a document without the entity's schema, save over a version that is not the one read, or drop a kind or a stage that opportunities still have.
Columns:
- id: Primary key.
- pipeline_id: The pipeline (pipelines) it runs, one profile each; never changed.
- name: The profile's name as its manager wrote it.
- document: The profile itself, in the shape the Sales entity's schema defines; validated at every write and read.
- version: Starts at 1 and goes up by one on every save.
- saved_by: FK to people; who last saved it.
- saved_at: When it was last saved.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.sales_subjects
One row is: one thing a company's sales opportunities are about — a kitchen, a policy, a house — found again however it is typed, so a returning customer is known.
Bucket: master · Customers & partners
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer, as an opportunity is added. The assistants' SQL roles are revoked.
Usage: the new opportunity form, the lists and the record, inside the Sales entity.
Reuse: what an opportunity is about, whatever the company calls it. Who it is with is on sales_subject_contacts; the customer is a people or companies row.
Do not: make a second row for the same thing (upsert on profile_id and subject_key), or keep a customer's details here.
Columns:
- id: Primary key.
- profile_id: The profile (sales_profiles) it was added under.
- name: The first line, as typed: "14 Example Street".
- detail: The second line, as typed; empty when there is none.
- subject_key: Generated: the name and detail on one line in lower case, unique within the profile.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.sales_subject_contacts
One row is: one person or company a sales subject is with, in the order they are addressed — someone on file, or only a name and a mobile.
Bucket: master · Customers & partners
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer, as an opportunity or one more contact is added. The assistants' SQL roles are revoked.
Usage: the lists, the record and the finding of someone known by a mobile only, inside the Sales entity.
Reuse: who a sale is with. The person's own details stay on people, the company's on companies.
Do not: copy an email here (someone with one is a people row), or put both a person and a company on one row.
Columns:
- id: Primary key.
- subject_id: The subject (sales_subjects) they are a contact of.
- person_id: FK to people; null for a company, and for someone known by a name and a mobile only.
- company_id: FK to companies; null for a person.
- name: Their name as it was typed.
- contact: A mobile, when that is how they are reached; null otherwise.
- role: What they are to it, in the company's words; empty when it says nothing.
- position: The order they are addressed in, from 0.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.sales_opportunities
One row is: what sales keeps of one deal on a profile's pipeline — its kind, subject, source, next step, follow-up and own fields — beside the deals row that holds its stage, owner and status.
Bucket: transactional · Pipeline activity
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer. It is written with its deal and goes with it. The assistants' SQL roles are revoked.
Usage: every Sales list, the record, Today and progress, inside the Sales entity.
Reuse: the sales details of a deal. Stage, owner, status, person and company are on deals and are never copied here; the moves are on deal_stage_log.
Do not: move a stage here (crm moves the deal), write lost_reason in crm's words (deals.lost_reason holds those), or write over fields without checking that updated_at is still as it was read.
Columns:
- deal_id: Primary key; FK to deals, one row a deal, deleted with it.
- profile_id: The profile (sales_profiles) it is sold under.
- kind: The kind of sale, by its key in the profile.
- subject_id: What it is about (sales_subjects).
- source: Where it came from, one of the profile's sources; null until somebody picks one.
- referrer_name: Who referred them, as typed; null when nobody did.
- referrer_person_id: FK to people; the teammate who referred them, when it was one.
- asked_for_person_id: FK to people; the teammate the customer asked for, whoever has it now.
- note: What the customer said when it came in.
- next_step: The one next step, in words.
- next_follow_up_on: The day of the next follow-up; rolls forward, never a second one.
- timing_note: The customer's own timing, in their words.
- timing_month: The month they named, as its first day.
- last_activity_at: When something was last logged on it; null when nothing was.
- stage_entered_at: When it reached the stage it is at.
- lost_reason: Why it was lost, one of the profile's reasons; null while it is not lost.
- fields: The company's own fields, by their key in the profile; money is in whole cents.
- nurture_step: How many steps of keeping in touch are done since it was lost.
- nurture_stopped_at: When contact was stopped; null while it goes on.
- nurture_stop_reason: Why contact was stopped, one of the profile's reasons.
- created_by: FK to people; who added it.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger, and what a change to fields is guarded by.
Evidence: <generated line>

### company_os.sales_activity
One row is: one call, email, text or note logged on one sales opportunity, at the stage it was then at.
Bucket: transactional · Pipeline activity
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer. A line is written once; undoing the last one deletes it. The assistants' SQL roles are revoked.
Usage: the record's history, Today, and the logger's own week, which only they see, inside the Sales entity.
Reuse: what was done on a sales opportunity. A touch with a person or company outside a sales pipeline is an interactions row.
Do not: count one person's lines for anybody else, or change a line after it is written.
Columns:
- id: Primary key.
- deal_id: The opportunity (sales_opportunities) it was logged on.
- stage_id: The stage (pipeline_stages) it was at; null once that stage is gone.
- kind: What was done. Valid values: [call, email, text, note]
- body: What was said, 4,000 characters at most; a note always has some.
- follow_up_on: The next follow-up it set; null when it set none.
- outcome: Whether they were reached. Valid values: [reached, no_answer]; null when it was not asked.
- before: The follow-up, next step, timing and place in the cadence as they were before it, which undoing it puts back.
- logged_by: FK to people; who logged it.
- occurred_at: When it was done.
- created_at: When the row was written.
Evidence: <generated line>

### company_os.sales_targets
One row is: one month's figure for one measure of one kind of sale. Never a person's.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer. The assistants' SQL roles are revoked.
Usage: the progress page, inside the Sales entity.
Reuse: a monthly target of a sales profile. The company's own revenue targets are revenue_targets.
Do not: add a person to it.
Columns:
- id: Primary key.
- profile_id: The profile (sales_profiles) it is for.
- kind: The kind of sale, by its key in the profile.
- month: The month, as its first day.
- measure: What is counted: won, or a stage reached, by its key in the profile.
- figure: The target, a whole number from 0 to 999.
- set_by: FK to people; who set it.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.sales_rota
One row is: one person who takes new opportunities of one kind of sale.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Sales entity (entities/sales), the only writer. The assistants' SQL roles are revoked.
Usage: deciding who a new opportunity goes to, inside the Sales entity.
Reuse: whose turn it is for a kind of sale. Who may work in Sales at all is a role (access_role_assignments).
Do not: read it as permission: someone on it who no longer holds the role is left out.
Columns:
- id: Primary key.
- profile_id: The profile (sales_profiles) it is for.
- kind: The kind of sale, by its key in the profile.
- person_id: FK to people; who takes them.
- takes_all: True for the one who takes every new one of the kind; false when they take turns. At most one a kind.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.property_settings
One row is: one thing an agency decided about how its records are read and its lists judged — its time zone, the first day of its records, how many days make a task long overdue, which job ranks a manager lists, what counts as legal or safety.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer: the settings a deployment's profile carries, then a manager's save. The assistants' SQL roles are revoked.
Usage: company_os.property_limits, the one view every other Property view reads them through; the sync reads the time zone and the first day.
Reuse: a threshold of a Property list. The settings of a rule with a legal clock are on property_rules.
Do not: put a threshold in a view or in code, or add a key without adding it to the check, and to property_limits when a view needs it.
Columns:
- key: Primary key: which setting, from the list the check names.
- value: What the agency decided; a check holds each key to the kind of value it takes.
- note: Why it is set so, in the agency's words.
- updated_by: FK to people; who last changed it.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.property_rules
One row is: one version of one rule about what cannot wait — late rent, a report owed, a dispute, a bond still open — with the days, step names and legal sections one agency works under.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer: the rules a deployment's profile carries, then a manager's new version. A version is never edited in place except to retire it.
Usage: the property_must_* and property_bonds_open views, which read only the shadow or live version.
Reuse: a rule that decides something must be done by a day. A plain threshold of a list is on property_settings.
Do not: write a law, a form's name or a checklist's name into a view; have two current versions of one rule; or make a rule live before a manager has read its shadow answers.
Columns:
- rule_key: Which rule; each has one view that knows its shape.
- version: Starts at 1 and goes up by one with every change; part of the primary key.
- status: shadow (worked out, shown to nobody but its reviewers), live, or retired.
- title: The rule's name as people read it.
- plain: What the rule asks for, in plain words.
- settings: Its days, the names of the tasks and steps it reads, and its legal sections, as the rule's schema in the entity defines them.
- sources: Where the rule comes from, as a list the page shows.
- note: Why this version was made.
- created_by: FK to people; who made this version.
- created_at: When the version was made.
Evidence: <generated line>

### company_os.property_groups
One row is: one group name from the agency's own system and what it means here — a team, a smaller group that covers for each other, or nothing.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer. A group with no row counts as a smaller group under its own name.
Usage: company_os.property_who (a person's team) and company_os.property_pods.
Reuse: what a group in the copied system stands for. The departments of the company itself are departments.
Do not: write a team's name into a view, or use it to say who may see what: that is the access roles.
Columns:
- name: Primary key: the group's name exactly as the other system has it.
- kind: team, pod (people who cover for each other) or none (left out of both).
- label: The name to show; null shows the group's own.
- position: The order teams are shown in, and which one wins when somebody is in two.
- is_backstop: Whether this team picks up a report nobody has sent in time.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.property_member_links
One row is: one account in the agency's system that is not simply one person — a shared account, or a second account of somebody who has one already.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer, from the agency's profile.
Usage: company_os.property_who, so work on a second account lands on its owner's list and work on a shared one on nobody's.
Reuse: only accounts of the copied system. A person's accounts elsewhere are on platform_identities.
Do not: point an alias at another alias (property_checks_now counts these), or list somebody with one ordinary account.
Columns:
- member_id: Primary key: the account (property_members), by the other system's id.
- kind: shared or alias.
- alias_of: For an alias, the account it counts as; null for a shared one.
- note: Why, in the agency's words.
- created_at: When the row was first written.
Evidence: <generated line>

### company_os.property_connections
One row is: the login to one outside property system, with its live access and refresh tokens.
Bucket: other · System config & plumbing
Tier: 3 support
Status: waiting
Origin: the Property entity's connect and refresh steps, the only writer. One refresh at a time, because the other side retires a refresh token once it is used.
Usage: the Property sync, server side only. Holds live credentials: the service role only, the assistants' SQL roles revoked.
Reuse: only the systems Property reads. QuickBooks is on qbo_connection.
Do not: read it outside the entity, log it, or copy a token into an environment variable.
Columns:
- system: Primary key: which system, by its adapter's name.
- account_id: The account in that system the login is for.
- access_token: The live access token.
- refresh_token: The token that buys the next access token; replaced every time it is used.
- access_token_expires_at: When the access token stops working.
- scope: What the login was allowed to do.
- connected_by: FK to people; who connected it.
- connected_at: When it was connected.
- last_refreshed_at: When its tokens were last renewed.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.property_sync_cursors
One row is: how far the Property sync has got through one kind of record, and how its last run went.
Bucket: other · System config & plumbing
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer.
Usage: the next run starts from it, and the lists say how fresh they are by it.
Reuse: only the Property sync. How every scheduled job ran is on routine_runs.
Do not: move a cursor forward past records that failed to save.
Columns:
- resource: Primary key: which kind of record.
- last_change: The last change counter read from the other system; null reads everything again.
- completed_at: When a read of everything last finished.
- last_run_at: When a run last started on it.
- last_success_at: When a run last finished on it.
- last_count: How many records that run read.
- incomplete: Whether the last run stopped before the end.
- last_error: What stopped it; null when it went well.
- created_at: When the row was first written.
- updated_at: When the row last changed; maintained by a trigger.
Evidence: <generated line>

### company_os.property_members
One row is: one account of the agency's own staff in the system it runs on, copied as it is there.
Bucket: master · People & org structure
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer; the other system is where it is changed.
Usage: company_os.property_who and company_os.property_pods, for whose list a thing is on.
Reuse: only as the staff of the copied system. The person is people, and person_id is the link.
Do not: add a staff detail here, or make a person from it.
Columns:
- id: Primary key: the other system's id.
- name: Their name there.
- email: Their address there, used once to find their people row.
- groups: The groups they are in there; property_groups says what each means.
- job_title: Their role there, as typed.
- person_id: FK to people; null until they are matched.
- is_present: False once the other system no longer lists them.
- content_hash: A digest of the record, to tell a change from a second read.
- synced_at: When the sync last saw it.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_contacts
One row is: one owner, tenant or supplier in the system an agency runs on, copied as it is there.
Bucket: master · Customers & partners
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer; the other system is where it is changed.
Usage: the tenant's name on a Property list, and the pairing of a task with a tenancy.
Reuse: only inside Property. A customer of the company itself is a people or companies row.
Do not: make people rows from it, add it to an email audience, or show an email or phone where a name will do.
Columns:
- id: Primary key: the other system's id.
- reference: Its reference there.
- name: Their name there.
- email: Their address there.
- phone: Their number there.
- is_owner: Whether they own a unit.
- is_tenant: Whether they rent one.
- is_supplier: Whether they do work on one.
- is_archived: Whether it is archived there.
- archived_at: When it was archived there.
- gone_at: When the other system stopped having it; null while it does.
- source_change: The other system's change counter for it.
- source_updated_at: When it last changed there.
- synced_at: When the sync last saw it.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_units
One row is: one flat, house or shop an agency looks after, copied from the system it runs on.
Bucket: master · Assets & code
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer; the other system is where it is changed.
Usage: every Property list, for the address and for whose unit it is.
Reuse: a unit under management. What a sales opportunity is about is sales_subjects.
Do not: change one here, or count an archived or gone one as managed.
Columns:
- id: Primary key: the other system's id.
- reference: Its reference there.
- address_text: Its address on one line.
- manager_id: Who manages it (property_members); null when nobody does.
- owner_contact_id: Its owner (property_contacts).
- tenant_contact_id: Its present tenant (property_contacts); null when empty.
- is_rental: Whether it is let rather than sold.
- is_vacant: Whether it is empty.
- next_inspection_on: The next inspection the other system has planned.
- is_archived: Whether it is archived there.
- archived_at: When it was archived there.
- gone_at: When the other system stopped having it; null while it does.
- source_change: The other system's change counter for it.
- source_updated_at: When it last changed there.
- synced_at: When the sync last saw it.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_tenancies
One row is: one tenancy of one unit, with its dates, its rent and how far behind it is, copied from the system an agency runs on.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer: the tenancy and its balance are two reads, each with its own digest.
Usage: the arrears, vacate, move in and renewal items, and the rules with a legal clock.
Reuse: an agency's tenancies. The company's own agreements are on agreements.
Do not: work out money from it: the other system keeps the ledger.
Columns:
- id: Primary key: the other system's id.
- unit_id: The unit (property_units).
- contact_id: The tenant (property_contacts).
- starts_on: The day it started or starts.
- ends_on: The day it ended or ends; null while nobody has given notice.
- agreement_starts_on: The first day of the current agreement.
- agreement_ends_on: The last day of the current agreement.
- next_review_on: The next rent review.
- next_increase_on: The day the next rent increase starts.
- break_lease_on: The day a tenant leaving early asked to go; null otherwise.
- is_active: Whether it is the one on its unit now.
- is_closed: Whether it is finished and closed there.
- rent_amount: The rent for one period, as the agency's system states it, in the agency's own currency.
- rent_period: How often the rent is paid.
- bond_amount: The bond held, in the agency's own currency.
- bond_reference: The bond's reference at whoever holds it.
- paid_to: The day the rent is paid to.
- arrears_days: How many days behind the rent is; null or 0 when it is not.
- arrears_amount: How much is owed, in the agency's own currency.
- is_present: False once the other system no longer lists it.
- content_hash: A digest of the tenancy, to tell a change from a second read.
- balance_hash: A digest of its balance, read apart.
- source_updated_at: When it last changed there.
- synced_at: When the sync last saw it.
- balance_synced_at: When the sync last read its balance.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_inspections
One row is: one inspection of one unit, booked or held, copied from the system an agency runs on.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer; the other system is where it is changed.
Usage: the inspection items, and the rules about a report owed.
Reuse: an agency's inspections of units under management.
Do not: read source_status in a view: state is what the adapter made of it.
Columns:
- id: Primary key: the other system's id.
- unit_id: The unit (property_units).
- manager_id: Who does it (property_members).
- kind: routine, entry, exit or another word the adapter passes on, in lower case.
- state: booked, held, closed, or unknown when the adapter does not know the other system's word.
- source_status: The other system's own word.
- starts_at: When it is booked for.
- due_on: The day it is due by when it is not booked.
- closed_at: When it was closed.
- is_published: Whether its report has been sent on.
- gone_at: When the other system stopped having it; null while it does.
- content_hash: A digest of the record, to tell a change from a second read.
- source_change: The other system's change counter for it.
- source_updated_at: When it last changed there.
- synced_at: When the sync last saw it.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_jobs
One row is: one repair or maintenance job on one unit, copied from the system an agency runs on.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer; the other system is where it is changed.
Usage: the job and quote items.
Reuse: an agency's maintenance jobs. The company's own work is on tasks.
Do not: read source_status in a view: state is what the adapter made of it.
Columns:
- id: Primary key: the other system's id.
- unit_id: The unit (property_units).
- manager_id: Who looks after it (property_members).
- number: Its number there.
- summary: What it is, on one line.
- state: open, quoted (waiting for a yes to a price), closed, or unknown when the adapter does not know the other system's word.
- source_status: The other system's own word.
- rank: How pressing it is, 0 to 3; null when nobody said.
- opened_at: When it was raised.
- due_on: The day it is due.
- closed_at: When it was closed.
- gone_at: When the other system stopped having it; null while it does.
- source_change: The other system's change counter for it.
- source_updated_at: When it last changed there.
- synced_at: When the sync last saw it.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_tasks
One row is: one task in the system an agency runs on, with its checklist, copied as it is there.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer; the other system is where it is changed.
Usage: the task items, and company_os.property_steps, which the rules with a legal clock read.
Reuse: only tasks of the copied system. A card on a board here is a tasks row, and a card about one of these names it as its subject.
Do not: tick or close one here, or read source_status in a view: state is what the adapter made of it.
Columns:
- id: Primary key: the other system's id.
- unit_id: The unit (property_units).
- manager_id: Who it is assigned to (property_members).
- contact_id: The tenant it is about (property_contacts); null when it is about none.
- summary: What it is, on one line.
- state: open, closed, or unknown when the adapter does not know the other system's word.
- source_status: The other system's own word.
- rank: How pressing it is, 0 to 3; null when nobody said.
- steps: Its checklist, in order: rank, name, done and the day it was done.
- opened_at: When it was raised.
- due_on: The day it is due.
- closed_at: When it was closed.
- gone_at: When the other system stopped having it; null while it does.
- source_change: The other system's change counter for it.
- source_updated_at: When it last changed there.
- synced_at: When the sync last saw it.
- changed_at: When what it says last changed.
Evidence: <generated line>

### company_os.property_parked
One row is: one thing somebody set aside on their own Property list until a day.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer, when its owner sets it aside.
Usage: company_os.property_person_items; the item comes back by itself on the day.
Reuse: only the Property list. A card set aside on a board is moved on the board.
Do not: hide something that cannot wait: a must stays on the page whatever is parked.
Columns:
- member_id: Whose list it is on (property_members); part of the primary key.
- item_id: The item, by its kind and its id there; part of the primary key.
- until_on: The day it comes back.
- parked_by: FK to people; who set it aside.
- parked_at: When they did.
Evidence: <generated line>

### company_os.property_done
One row is: one thing somebody said is done, before the other system says so too.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer: a person marks it, and the sync notes when it is still open there afterwards.
Usage: the person's own list, which shows it as done and says so when the other system disagrees.
Reuse: only the Property list.
Do not: count these for anybody: they are a person's own marks. And never treat one as closing the record there.
Columns:
- item_id: Primary key: the item, by its kind and its id there.
- kind: What kind of item.
- source_id: Its id in the other system.
- for_member_id: Whose list it was on (property_members).
- done_by: FK to people; who said so.
- done_at: When they said so.
- still_open_at: When a later sync found it still open there; null while it has not.
Evidence: <generated line>

### company_os.property_vacate_facts
One row is: one thing somebody noted about one tenant's leaving, never changed afterwards; the newest one of its kind counts.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Property entity (entities/property), the only writer. A correction is a new row.
Usage: company_os.property_vacates reads "not_vacate"; the leaving page reads the rest.
Reuse: what an agency notes about a tenancy ending and the copied system has no place for.
Do not: edit or delete one, or write a tenant's personal circumstances here.
Columns:
- id: Primary key, in the order they were written.
- tenancy_id: The tenancy (property_tenancies).
- fact: What kind of fact; "not_vacate" says the tenant is staying.
- value: What was noted; null takes an earlier one back.
- set_by: FK to people; who noted it.
- set_at: When.
Evidence: <generated line>

### company_os.property_checks
One row is: one thing the Property lists checked about themselves after one sync, and whether it held.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: waiting
Origin: the Property sync (entities/property), the only writer, from company_os.property_checks_now and its own comparisons with the other system.
Usage: the line that says whether the lists can be trusted today.
Reuse: only the Property lists.
Do not: keep a name or an address in the detail: counts and ids only.
Columns:
- id: Primary key, in the order they were written.
- checked_at: When it was checked.
- check_key: What was checked.
- scope: What it was checked on: all, or one kind of record.
- expected: The number it should be.
- actual: The number it was.
- ok: Whether it held.
- detail: What helps to find the cause: counts and ids.
Evidence: <generated line>

### company_os.property_snapshots
One row is: how many things one team had under one heading on one day.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: waiting
Origin: company_os.property_take_snapshot(), called by the Property sync once a day; a second call the same day writes nothing.
Usage: the trend beside each heading on the leaders' page.
Reuse: only the Property lists. A company's money figures by night are on revenue_snapshots.
Do not: add a person to it: it is by team on purpose.
Columns:
- day: The day, where the agency works.
- team: The team; null for units nobody's team manages.
- category: The heading; "dates_pushed" is how many dates were moved later since the last snapshot.
- n: How many.
- taken_at: When it was counted.
Evidence: <generated line>

### company_os.property_item_dates
One row is: the date one open thing had at the last daily snapshot, kept only to tell whether it was moved later.
Bucket: other · Logs, audit & telemetry
Tier: 3 support
Status: waiting
Origin: company_os.property_take_snapshot(), which replaces every row each day.
Usage: the "dates_pushed" count of the next day's snapshot.
Reuse: nothing else; it holds one day only.
Do not: read it as history.
Columns:
- item_id: Primary key: the item, by its kind and its id there.
- item_date: Its date that day.
- seen_on: The day it was read.
Evidence: <generated line>

### company_os.replenishment_profiles
One row is: one replenishment profile — one warehouse's rules for restocking its pick faces from reserve (zones, exclusions, item rules, bands, moves and the operator's words), held as a document so no warehouse's thresholds or BIN names live in code.
Bucket: master · Reference & rules
Tier: 3 support
Status: waiting
Origin: the Replenishment entity's profile actions (entities/replenishment), the only writer: import and save, each validated by the entity's profile schema and bumping the version. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: the Replenishment profile page and the run upload, inside the Replenishment entity.
Reuse: any rule set for turning a stock export into restocking jobs. A run keeps its own snapshot of the document, so editing a profile never changes a run already made from it.
Do not: write the document without the entity's schema, store stock counts on it (they live on the runs and jobs), or delete a profile a run was made from (archive it).
Columns:
- id: Primary key.
- name: The profile's name as its manager wrote it.
- warehouse: The warehouse or site the profile describes, as its manager names it.
- document: The profile itself, the shape the Replenishment entity's schema defines; validated at every write and read.
- version: Starts at 1 and goes up by one on every save, so a run can say which version it was made from.
- saved_by: The person (company_os.people) who last imported or saved it.
- saved_at: When it was last imported or saved.
- archived_at: When it was archived; null while it is in use.
- archived_by: The person (company_os.people) who archived it.
- created_at: When the profile was first imported or created.
- updated_at: When the row last changed; maintained by a trigger.
- is_practice: True for a made-up row of the practice company, false for a real one. Set by the database from the request and never changed.
Evidence: <generated line>

### company_os.replenishment_runs
One row is: one replenishment run — one uploaded stock export turned into restocking jobs by one profile, from draft through sent to the scanners and closed.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Replenishment entity's run actions (entities/replenishment), the only writer: upload writes the run once with its jobs; send and close move its status. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: the Replenishment runs pages, the scanner route and the offline download, inside the Replenishment entity.
Reuse: one week's (or one day's) restocking work from one export. The jobs are on replenishment_jobs; the uploaded file is in the private replenishment-exports bucket.
Do not: re-run the engine against a stored run (the jobs are written once at upload), or read the live profile for a run's rules (read profile_snapshot).
Columns:
- id: Primary key.
- profile_id: The profile (replenishment_profiles) the run was made from.
- profile_version: The profile's version at upload.
- profile_snapshot: A copy of the profile's document at upload, so the run never changes when the profile is edited.
- file_name: The uploaded export's file name as it was on the uploader's machine.
- storage_path: Where the uploaded export is kept in the private replenishment-exports bucket.
- data_rows: How many non-blank data rows the export had, counted before any row was filtered.
- truncated: True when the export had few enough rows to have been cut off by the system that wrote it.
- left_out: The items held in reserve that the profile could not read, each with its item code, description and reason.
- status: Where the run stands. Valid values: [draft, sent, closed]
- uploaded_by: The person (company_os.people) who uploaded the export.
- uploaded_at: When the export was uploaded and the run written.
- sent_by: The person (company_os.people) who sent the run to the scanners.
- sent_at: When the run was sent to the scanners; null while it is a draft.
- closed_by: The person (company_os.people) who closed the run.
- closed_at: When the run was closed; null while it is open.
- created_at: When the row was written.
- updated_at: When the row last changed; maintained by a trigger.
- is_practice: True for a made-up row of the practice company, false for a real one. Set by the database from the request and never changed.
Evidence: <generated line>

### company_os.replenishment_jobs
One row is: one replenishment job — one item to move from reserve to its pick face in one run, in walking order, with who finished it and with which BIN.
Bucket: transactional · Client delivery & work
Tier: 3 support
Status: waiting
Origin: the Replenishment entity (entities/replenishment), the only writer: upload writes every job of a run once; completing and reopening a job set or clear its completion. Nothing else writes it; the assistants' SQL roles are revoked.
Usage: the scanner route, a run's detail page and the offline download, inside the Replenishment entity.
Reuse: one restocking task an operator works at the shelf.
Do not: recompute a job from the profile, or set a completion without all of done_at, bin_used and done_by.
Columns:
- id: Primary key.
- run_id: The run (replenishment_runs) the job belongs to.
- position: The job's number in the run, from 1, in walking order.
- item: The item code as the export spelled it.
- description: The item's description as the export spelled it.
- rule_label: The label of the profile rule that decided the job.
- band_label: The label of the band that decided the job.
- pick_total: The quantity on the pick face when the export was taken.
- reserve_total: The quantity in reserve when the export was taken.
- move_text: What to move, as the operator reads it ("12", or "8 or 12" when the operator chooses at the shelf).
- collect: Where to collect from, in walking order: each reserve location with its quantity.
- destinations: The pick locations suggested to put it in, first choice first; empty when the item has no pick location yet.
- done_at: When the job was finished; null while it is open. Reopening clears it.
- bin_used: The BIN the operator scanned or typed when finishing it, trimmed and never checked against a pattern. Reopening clears it.
- done_by: The person (company_os.people) who finished it. Reopening clears it.
- created_at: When the job was written.
- updated_at: When the row last changed; maintained by a trigger.
- is_practice: True for a made-up row of the practice company, false for a real one. Set by the database from the request and never changed.
Evidence: <generated line>

---

## Dropped by design

### company_os.platform_identities
One row is: one mapping between a person or company here and their identity on an external platform.
Bucket: master · Customers & partners
Tier: 1 spine
Status: dead
Origin: DROPPED 27 Aug 2026 in the redundancy cleanup (zero code references at the time). The design intent stands: recreate this table when the AIO bridge is built, rather than adding external-id columns to spine tables.
Usage: none — does not exist.
Evidence: dropped (stamped 28 Aug 2026)

## Graveyard

Executed 27 Aug 2026 (`drop_redundant_tables_cleanup_20260827`, approved by engineering leadership; archives of non-empty tables in schema `graveyard_20260827`): the content system (6 tables + pillar_channels), one_on_ones + one_on_one_sessions, skills + person_skills + person_relationships, touchpoints, stage_templates + stage_template_stages, requisition_loop_interviewers, platform_identities, rate_limit_log, ai_screen_corrections, brand_contacts, metrics + metric_readings, six htt tables (goal_events, pr_attribution_overrides, roi_actuals, scenarios, survey_invitations, work_sessions), the entire agents schema, and the legacy public schema (19 tables, 5 views). The auth signup trigger `handle_new_user` went with it — new auth signups no longer auto-create an employees row.

Executed 28 Aug 2026 (pending deploy where noted): `marketing_calendar` → `marketing_content` (applied; compat view since dropped); `meeting_notes` dropped, folded into `meetings` as source='notes' rows; `meeting_links` → `meeting_associations`; `team_knowledge` → `company_information`; `compensation` → `compensation_sensitive`; legacy `goals` dropped and `coaching_goals` promoted to `goals`.

Executed 28 Aug 2026, applied directly (not in migration history): `campaigns` dropped (superseded by `marketing_campaigns`); the meeting_notes fold and meeting_links rename were also applied directly — their migration files no-op safely on deploy.

Written 25 Sep 2026, pending apply (`20260925100000_capacity_model`, card S.7): `availability_blocks` dropped. It modelled availability per person, which the capacity model deliberately does not (roles and hours, never people), and no code read it; `capacity_roles` and `capacity_commitments` replace it. Its three production rows are recorded by id in the migration.

Written 29 Oct 2026, applied 30 Oct 2026 (`20261029180000_remove_site_schema_and_role`, card A.79.11, #2438): the `site` schema, its views `site.posts` and `site.open_roles`, the table `site.intake` and the role `site_app` were dropped, the day `20261029160000` created them for ADR 0034's site contract. It was decided that the marketing site keeps the normal full-database access instead. Nothing ever read or wrote them; intake held no rows and the role never had a password.

Superseded, still present because code references them — remove the code paths, then drop: `tags` + `taggables`.

On hold, re-verdict with owners: `marketing_pillars`, `requisition_loop_steps`, `event_agenda_staff`.
