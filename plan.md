# DUODEAL — implementation plan

## Product scope and approach

Deliver a polished, responsive, database-backed web MVP demonstrating DUODEAL’s commercial dealmaking loop for multiple real users. Use Manus OAuth for account identity and the managed MySQL database for shared marketplace records. Support buyer/seller personas, merchant profiles, marketplace offers, private-by-default purchase requests, GroupBuy participation, seller quotations, negotiation history, user-specific My Deals, and explicit acceptance/rejection of proposals. GroupBuy interest is non-binding; only participants who explicitly accept the disclosed threshold terms and submit qualifying quantities are automatically committed when the qualifying target is reached. Support global-ready location and currency fields while presenting South African Rand and KwaZulu-Natal as the pilot context. Include a real AI-assisted commercial proposal suggestion only when credentials are available; suggestions never send automatically, create offers, alter authority limits, or accept deals. Keep payments, merchant verification approval, fulfilment integrations, country-specific legal compliance, and transaction settlement out of the live scope.

## Superseding approved Phase 2 decision and implementation status

The approved implementation specification at `upload/pasted_content.txt` supersedes conflicting earlier product decisions: buyer requests default to private; GroupBuy uses threshold-triggered commitments only for participants who explicitly opt in and submit qualifying quantities; and `musamkhize2/DUODEAL` remains public. GroupBuy acceptance snapshots, consent timestamps, participant trigger timestamps and a committed lifecycle state are implemented with additive migration 0003. Durable in-app threshold notifications are part of candidate branch `manus/gap-in-app-notifications-2026-12-27`: one notification per eligible committed participant is inserted in the threshold transaction, returned only to its recipient, and marked read idempotently. The isolated local MariaDB suite now passes **31/31**, with migrations `0000`–`0005` applied from empty and nine DB integration cases. Added expiry-versus-join and withdrawal-versus-threshold concurrency coverage; persisted quantities reconcile to committed memberships, with matching events/notifications. The temporary database was removed. Legal/policy review, real authenticated buyer/seller/merchant E2E, operations/recovery evidence and release authorization remain open. No staging or production migration occurred.

## Implementation architecture

Use the initialized React 19 / TypeScript / Vite client, Express/tRPC server, Drizzle/MySQL database, and platform authentication. The existing OAuth/user table is the identity source. Add normalized records for merchant/business profiles, offers, buyer deal requests, GroupBuy groups and memberships, supplier quotations/proposals, and auditable negotiation events. Every private query/mutation derives the actor from the validated session, filters by owner/member, validates inputs server-side, and never trusts a client-supplied user ID. Public discovery exposes only published offer/request fields. Membership, status transitions, price limits, and proposal acceptance are checked on the server. Do not perform destructive database operations or seed test users; managed development and production share the same database.

Expose domain operations through typed tRPC routers and keep schema changes additive with committed Drizzle migrations. Reuse the starter OAuth/session checks; never simulate a logged-in Preview user or allow development bypasses. Allow public users to browse published sample content only if actual shared records are present; do not insert demo data implicitly. Logged-out users see a sign-in action before personal transactions. Include an onboarding step for individual/business persona and merchant profile; represent unreviewed businesses as pending rather than verified.

If the platform LLM service variables are available, a protected endpoint may request a short, non-binding negotiation suggestion from the current deal facts and participant-authorized limits. Validate and bound the output, label it as AI-assisted, store the resulting suggestion/audit event, and require a participant to send or accept it explicitly. The model cannot issue binding offers or call transaction tools. Gracefully explain unavailable AI service without affecting manual deal flows. Never process or store payments; checkout and settlements are marked as integration required.

Implement a responsive marketplace workspace with Overview, Marketplace, Deal Requests, GroupBuy, My Deals, Negotiation Centre, and Merchant Hub. Include listing/request creation forms, searchable/filterable public offers, volume prices, group progress and join/leave status, quotations, owner/member-specific activity, threaded negotiation records, explicit accept/reject actions, and an audit trail. Use clear loading, empty, error, and logged-out states. Model currency as ISO codes and location as country/region so additional markets do not require a schema rewrite.

Create a detailed README explaining setup, routes, auth, schema/migrations, core flows, role boundaries, AI limits, payment/verification/compliance limitations, and production roadmap. Maintain `/manus-routes.json` to match actual page routes. Preserve useful starter health and auth routes.

## Project structure

- `client/src/pages/Home.tsx`: workspace shell, route/view composition and dashboard.
- `client/src/components/`: reusable navigation, cards, filters, forms, statuses, and dialogs.
- `client/src/lib/`: typed tRPC client, formatting, shared interface helpers.
- `client/src/index.css`: responsive design system and module styling.
- `drizzle/schema.ts`, `drizzle/*.sql`: domain tables and additive migrations.
- `server/db.ts`: ownership-aware domain queries.
- `server/routers.ts` and domain router modules: authenticated, validated domain operations.
- `server/_core/`: preserve the starter’s OAuth, session, and health infrastructure.
- `public/manus-routes.json`: declared page routes.
- `README.md`: developer setup, data model, flows, boundaries, roadmap.
- `plan.md`, `TODO.md`: product/build decisions and tracked outcomes.

## Design direction

Three possible directions and low-tail estimates: **Swiss trade journal** (0.06), **warm logistics editorial** (0.04), **neo-industrial command console** (0.03). Choose **Swiss trade journal**: a crisp, optimistic commercial interface with editorial typography and tactile deal cards.

- **Design movement:** contemporary Swiss editorial design meets a considered African trade journal.
- **Core principles:** put actionable commercial opportunities first; make trust and negotiation state legible; keep dense business information calm and scannable; design mobile-first for real buyers and merchants.
- **Color philosophy:** deep forest ink conveys reliability; warm paper backgrounds feel human; a vivid acid-lime accent signals mutual value and decisive actions; muted clay and amber identify time-sensitive opportunities.
- **Layout paradigm:** a left-hand workspace rail frames a wide, asymmetric editorial canvas; a narrow activity strip and staggered offer cards create movement without dashboard sameness.
- **Signature elements:** interlocking “D” deal-mark; lime transaction-value highlights; thin route-line motifs connecting buyers, suppliers, and milestones.
- **Interaction philosophy:** direct manipulation with visible consequences; clicks reveal deal detail and next steps; irreversible-sounding language is avoided, and accepting a proposal always requires an explicit participant action.
- **Animation:** subtle 160–220ms fades and positional transitions; progress changes animate briefly; respect reduced-motion settings; no looping decoration.
- **Typography system:** Manrope for interface and figures, paired with Newsreader for editorial section headings; clear numeric hierarchy with tabular numerals.
- **Brand essence:** a mutual-value marketplace that actively assembles better commercial deals for people and businesses; **direct, resourceful, trustworthy**.
- **Brand voice:** confident and specific, never inflated. Example: “Good buying starts with buying together.” “A better price, with the terms in plain sight.”
- **Wordmark & logo:** custom compact interlocking double-D ligature inside a square deal stamp, paired with uppercase DUODEAL wordmark.
- **Signature brand color:** electric leaf green, reserved for the mark, committed progress, and primary action.


## Phase 2 — Transaction integrity, isolated environments and launch readiness

### Approved scope and implementation approach

Implement the approved Phase 2 specification in the existing React/TypeScript/Vite, Express/tRPC, Drizzle/MySQL and Manus OAuth application. Preserve the working MVP and use additive, reversible migrations. Do not add payments, settlement/escrow, supplier verification, fulfilment, tax/refund/shipment services, actual Deal Desk staffing, or autonomous AI negotiation. AI suggestions remain non-binding. Do not treat a GroupBuy interest as a purchase commitment or imply payment, fulfilment, verification, or staff assignment that does not exist.

### Environment separation and transaction-safety boundary

The active Webdev project has one project-scoped managed MySQL service; its default development and published `DATABASE_URL` point to the same production database, and the platform does not provision a second managed database for this project. Read-only privilege inspection confirmed the managed account can create databases/users and grant database-scoped permissions. Use this capability to provision two **empty, separate MySQL databases** on that service: a development database for controlled feature work and a staging database for integration/acceptance journeys. Production remains in the existing managed database. Do not copy production/customer data into either database.

Create distinct database users for development and staging, with privileges limited to their respective schemas. The current provisioner derives each restricted-user password deterministically with HMAC-SHA-256 from the password in the managed production DSN and an environment-specific context string; it does not collect or store a separate protected credential. This avoids placing derived passwords in project files, but the credential separation is limited: anyone who obtains the managed DSN password and derivation inputs can reproduce the scoped passwords, and rotation of the managed credential changes the derived values. Treat this as a constrained interim design, not independent secret custody. The application/Preview staging process, migration tools, and E2E harness must connect using the scoped staging user, never the production database credential. A guarded wrapper derives host/port/TLS settings from the platform DSN, replaces the database/user/password with the selected environment's values, and removes the production DSN from the child application's environment. Production continues using the platform-injected `DATABASE_URL`. Refuse to start or migrate if the environment is unknown, the target schema equals the production schema, or the connected database/user does not match the explicit expected staging identity. The connection validator must establish the database name and effective user/privilege scope before any test write.

This is logical isolation by distinct database and least-privilege database user on the same managed MySQL service, not a separate physical MySQL server. The platform exposes no second managed instance through the active project. Keep the distinction explicit in environment documentation and launch-readiness findings; if policy later requires physical-service isolation, migrate staging to a separately provisioned provider before broader launch.

Use the Webdev Preview served by the development process as the staging application origin only after it is configured to use the staging schema. Keep the published domain on production configuration. Provide explicit development/staging start and migration commands, environment banners/health metadata, guarded staging reset instructions, and an allowlisted E2E origin. The E2E harness must prove the stage DB identity before sending requests, reject production/unknown origins, and retain its explicit write opt-in, isolation confirmation, three distinct fresh authenticated sessions and cookie-value secrecy.

### Data integrity and workflow implementation

Implementation progress: the current local candidate includes the Phase 2 transaction, consent, immutable quotation-version/acceptance, and idempotency work, plus migration `0005` and the authenticated notification inbox. `pnpm check`, `pnpm build`, and the full 29-test suite pass; the DB-backed suite ran after replaying `0000`–`0005` into a fresh disposable loopback-only MariaDB. That is local isolated evidence, not proof of managed schema state. No managed staging or production database was changed for the notification gap. The staging/production migration histories still need read-only verification, and no authenticated multi-account real-user acceptance run is recorded. Auto-publish was previously verified false at revision 2; confirm it again before any release-triggering checkpoint, which remains separately unauthorized.

Use Drizzle transactions plus MySQL row locks or conditional versioned updates for GroupBuy membership, quotation transitions, counteroffers and buyer decisions. Derive aggregates from qualifying memberships or update them under the same lock/transaction; add appropriate unique/check/index constraints and idempotency protection. All related business events and status changes commit or roll back together. Never use application checks performed before the transaction as the sole concurrency control.

Formalize GroupBuy as distinct non-binding interest and explicit commitment stages. Document the meaning and authorized transitions for Draft, Open, Target reached, Confirmation pending, Confirmed, Fulfilment pending, Completed, Expired, Cancelled and Failed. Release-scope policy is that interest is non-binding; a commitment must not be described as binding unless final terms and applicable legal/payment conditions are explicitly satisfied. Define permitted quantity changes, withdrawal, confirmation deadline, extensions and cancellation authority; retain append-only actor/time/state/quantity/terms events. Payments/fulfilment remain out of scope, so no state or copy may suggest that funds were charged or goods were shipped.

Enforce expiry in the server operation, not only the UI. Use UTC storage and explicit validity for offers, requests, quotations and GroupBuys; reject expired direct-API actions at deadline boundaries, retain authorized history, and require an explicit authorized reopen/extension where allowed. The initial safe request policy is Private by default. Implement explicit Private, Matched suppliers and sanitized Public brief visibility, construct supplier responses from allowlisted fields, hide maximum authorized buyer price and private messages/documents by default, and audit visibility changes.

Store complete commercial proposal terms and immutable versions for each original quote/counteroffer, including applicable product/specification, quantity, unit price/currency, tax treatment, delivery charges/location/schedule, payment terms, validity, conditions and supporting-document references. Acceptance must atomically select an eligible current quotation version and create an immutable acceptance snapshot with buyer/seller/request/version, terms and timestamp; later amendments are separate authorized records.

### Security, tests and operational evidence

Retain Manus OAuth and server-derived actor identity. Build multi-account authorization tests for individual/business buyer and seller, merchant, dealmaker and administrator roles (where those roles are actually provisioned). Cover cross-owner IDOR, quote/request/group history privacy, privileged operations, expired sessions, invalid/replayed submissions and accepted-term tampering. Do not invent admin/dealmaker privilege or claim MFA if the platform does not provide it.

Extend the existing guarded E2E foundation to cover merchant onboarding/offer, buyer request and visibility, supplier quote, counteroffer history, buyer acceptance snapshot, GroupBuy interest/commitment/lifecycle, expiry, and unauthorized access. Add controlled concurrency and failure/retry tests against staging only. Report test ID, workflow, environment, identities (non-sensitive aliases only), expected/actual result, pass/fail, defect, evidence and retest. Distinguish source checks/build/unit tests from real authenticated E2E; never claim an unrun journey passed. Keep database credentials, session cookies, tokens and confidential negotiation content out of source and logs.

Implement safe health/environment identity reporting, structured technical error events without secrets or private negotiation contents, commercial audit events, and documented monitoring, backup/recovery, deployment/rollback and incident escalation procedures. Document the Manus-managed canonical repository, separate public GitHub snapshot, review/commit/push process, deployment relationship and rollback path. Preserve current public GitHub visibility unless the user expressly chooses otherwise; no transfer/adoption or visibility change is implied. Respect the requirement that production release remains separately authorized; the current auto-publish configuration must be reconciled before a production-triggering checkpoint.

### Existing project structure responsibilities

- `server/dealRouter.ts` and related server domain modules: authenticated transaction operations, server-side expiry, visibility allowlists, state transitions and atomic histories.
- `server/db.ts`: typed MySQL access; transaction/locking helpers and strict environment-aware DSN use.
- `drizzle/schema.ts`, `drizzle/*.sql`: additive domain constraints, versions, snapshots, lifecycle, visibility and audit tables.
- `scripts/staging/`: protected environment-specific DSN wrapper, provisioning/verification, migration and guarded reset utilities; never store passwords or live data in files.
- `scripts/e2e/marketplace-journeys.mjs` and focused tests: isolated staging-only authenticated, security, concurrency, rollback and retry evidence.
- `client/src/pages/Home.tsx` and shared components: clear interest/commitment, expiry, privacy, accepted-term and Deal Desk-request messaging without implying excluded services.
- `README.md`, `TODO.md`, and Phase 2 handover documents: environment URLs/commands, policy decisions, deployment/rollback, limitations, test/security/transaction evidence and release recommendation.
