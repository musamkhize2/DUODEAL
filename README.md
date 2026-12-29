# Deal-Collective — Global Deals. Shared Value.

Deal-Collective is a responsive, database-backed commercial marketplace MVP. It demonstrates buyer requests, seller offers, GroupBuy demand aggregation, quotations, and an auditable negotiation thread for authenticated users. The marketplace is global: country, currency, and local commercial terms belong to each individual deal.

> **Prototype and transaction notice:** Deal-Collective is not a live payment service or a verified-supplier directory. PayPal checkout is sandbox-only; no live charge or customer funds are involved. Business profiles remain “Pending review”; listings and supplier claims are not independently verified. GroupBuy threshold commitments are recorded according to participant opt-in and disclosed terms, and shipping, tax, customs, refunds, or fulfilment are not connected. GroupBuy binding language requires legal review before live use. Confirm transaction and legal terms separately before relying on them.

## Built product flows

- **Accounts:** Manus OAuth and the starter’s server-validated application session. Users can browse public marketplace content while logged out; creating and managing private business activity requires sign-in.
- **Marketplace:** Search and filter published offers by category. Seller offers include description, price/currency, stock, minimum order, country/city, and delivery terms. A marketplace enquiry starts a buyer-led request seeded from the selected offer.
- **Deal requests:** Authenticated buyers publish requirements, quantity, location, delivery needs, optional target and maximum unit prices, required date, and permission to aggregate demand. Public supplier briefs do not disclose the buyer’s target or maximum price.
- **Merchant Hub:** An authenticated seller can submit a business profile and publish offers. The status begins as “Pending review” and is never promoted to verified by the application.
- **GroupBuy:** Authenticated users create a group with target, deadline and commercial terms; interest is non-binding. Before entering a qualifying quantity, participants must explicitly accept the disclosed threshold-trigger terms. If qualifying committed quantities reach the target before expiry/cancellation, the transaction atomically records the threshold and triggers eligible participants' commitments; interest never counts. Progress separates interest from qualifying quantity. Each eligible committed participant receives one durable in-app notification in that same transaction. The authenticated inbox lists only the current user's notices and supports idempotent mark-read. Notice copy states that no payment or fulfilment has occurred. Email, SMS, push and offline delivery are not implemented; payment, supplier verification and fulfilment are not connected.
- **Quotations and negotiation:** Suppliers can quote against open requests. Only the request’s buyer may accept or reject a quotation. Messages, counteroffers, AI suggestions, and decisions are timestamped in the negotiation timeline. Counterparty reads are role-filtered; private buyer price limits are not returned to suppliers. Buyers also have a Deal Twin comparison for quotes on the same request and in the same currency, ranked by stated unit price, delivery days, or quantity coverage. It does not calculate landed cost or convert currencies; unspecified charges stay unspecified.
- **DealMaker:** When the managed AI service is available, an authenticated participant may request a short, non-binding language draft. It is saved as a clearly labelled suggestion and cannot send or accept an offer. If the service is unavailable, manual negotiation remains usable.
- **My Deals:** A signed-in user sees their requests, offers, and quotations, with participant-specific negotiation access.

## Stack and structure

The app uses React 19, TypeScript, Vite, Tailwind CSS, Express, tRPC, Drizzle ORM, and the project’s managed MySQL database.

Production release remains **unauthorized**. Earlier isolated evidence used a fresh temporary loopback-only MariaDB with migrations `0000`–`0005` and passed **31/31 tests**, including nine database integration cases. In the current PayPal checkout change, `pnpm check`, `pnpm test` (**27 passed; nine DB integration tests skipped**), and `pnpm build` passed; no database integration run or application of migration `0006` was performed. New controlled races proved that a join waiting behind the GroupBuy row lock is rejected when the deadline has passed, and that withdrawal-versus-threshold ordering leaves `currentQuantity` equal to committed member quantities with consistent threshold events and notices. The disposable server and data directory were removed. `pnpm check` and `pnpm build` passed. The build still reports the existing `/api/platform/config.js` bundling warning and a client chunk above Vite’s 500 kB advisory threshold. A separate no-database run previously passed 22 tests and skipped the DB cases. These tests establish disposable local MariaDB evidence only, not managed-environment migration compatibility. Full real-account buyer/seller/merchant E2E, legal review, backup/restore and incident exercises, production runtime verification, and explicit release authorization remain open. In-app GroupBuy notices are implemented; external email/SMS/push delivery is not. See `RELEASE_READINESS.md` for current evidence and gates. Auto-publish was previously verified false (revision 2); no production release or managed-database migration was initiated. The active Webdev canonical repository is Manus-managed. The candidate is pushed to public GitHub on branch `manus/gap-in-app-notifications-2026-12-27`; verify its current branch head and keep public `main` unchanged at `8122d24549189894638998d9dbb007e1c770258c`. The histories remain unrelated; do not force-push or merge blindly—reconcile the source of truth before integration.

| Path | Responsibility |
| --- | --- |
| `client/src/pages/Home.tsx` | Responsive Deal-Collective workspace, branded navigation, walkthrough and product flows |
| `client/src/components/NotificationInbox.tsx` | Authenticated, recipient-scoped notification inbox and idempotent mark-read UI |
| `client/src/components/DealTwin.tsx` | Buyer-facing same-request quote comparison panel |
| `client/src/lib/dealTwin.ts` | Deterministic quote grouping, expiry eligibility, and priority ranking |
| `server/dealTwin.test.ts` | Deal Twin matching, currency, ranking, and expiry tests |
| `client/src/index.css` | Deal-Collective navy-and-gold brand tokens, responsive layouts, and form styling |
| `client/src/_core/hooks/useAuth.ts` | Starter auth hook; validated identity state and logout |
| `client/src/const.ts` | Starter Manus OAuth login navigation |
| `server/routers.ts` | Root tRPC router, system and auth routes |
| `server/dealRouter.ts` | Marketplace, requests, merchant profiles, groups, quotations, notifications, and negotiation procedures |
| `server/db.ts` | Shared MySQL connection and user persistence helpers |
| `drizzle/schema.ts` | User and Deal-Collective domain table definitions |
| `drizzle/0000_initial_users.sql`–`drizzle/0005_0005_user_notifications.sql` | Ordered MySQL-compatible schema migration chain (six migrations) |
| `drizzle/0001_duodeal_marketplace.sql` | Additive marketplace-table migration |
| `drizzle/0004_write_idempotency.sql` | Additive idempotency and write-deduplication schema |
| `drizzle/0005_0005_user_notifications.sql` | Recipient-scoped in-app notices, unique event/read keys, and inbox index |
| `client/public/manus-routes.json` | Actual website route manifest and route display titles |
| `client/public/deal-collective-logo.png` | Transparent navy-and-gold globe-and-orbit brand mark used in the site and project branding |
| `client/index.html` | Document title, theme color, and search description |
| `app.config.ts` | Project-level logo metadata |
| `architecture.md` | Current application structure and approved Deal-Collective visual direction |
| `plan.md` / `TODO.md` | Approved product direction and implementation criteria |

The marketplace tables are `merchant_profiles`, `listings`, `deal_requests`, `group_buys`, `group_buy_members`, `user_notifications`, `quotations`, and `negotiation_events`. User-owned data is keyed to the session user ID; notification reads are filtered by the validated recipient, and quotations/messages are checked against buyer/seller participants. Buyer maximum pricing is retained for the buyer’s private request but omitted from supplier-facing discovery and quotation responses.

## Running and migrations

Dependencies are pinned in `package.json` and `pnpm-lock.yaml`. From the project directory:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
pnpm dev
```

The preview runs the declared staging command on port `3000`; the staging wrapper replaces the production DSN with a least-privilege staging DSN and verifies database identity/privileges before starting the application. Express serves `/api/health` and the Vite client.

For ordinary commands, the bare migration script uses the `DATABASE_URL` in its environment and must not be pointed at production for experimental work. Phase 2 provides explicit isolated commands:

```sh
pnpm db:provision:isolated
pnpm db:migrate:development
pnpm db:migrate:staging
pnpm dev:development
pnpm dev:staging
```

The provisioner creates separate development and staging schemas/users on the project's single managed MySQL service. This is logical schema/user isolation, not a separate physical server; never copy production data into either schema. The wrappers fail closed on unknown environments and verify the connected schema, user, and privilege scope. Their distinct passwords are currently derived locally with HMAC-SHA-256 from the managed DSN password and environment context, rather than independently entered/stored secrets; this limits credential separation and means managed-password rotation changes derived credentials. The checked-in migrations are additive and preserve the OAuth users table. Do not run destructive experiments or seed test accounts against production.

The transaction-integrity path wraps GroupBuy creation/membership updates, threshold notifications, quotation creation, counteroffers, and buyer decisions in database transactions with row locks; buyer decisions also use a conditional state update. The 27 December isolated suite verifies rollback on GroupBuy audit and notification insert failures, expired-join non-persistence, and recipient-scoped notification delivery/read replay. Expiry-versus-join/cancellation boundary races and final quantity reconciliation still need dedicated evidence. The guarded journey harness requires three distinct fresh authenticated sessions and explicit write confirmations; no full authenticated multi-account acceptance run is recorded. Production release remains separately unauthorized. Do not call Publish or run production migrations until the gates in `RELEASE_READINESS.md` are satisfied and release is explicitly authorized.

## Isolated end-to-end journey harness

`scripts/e2e/marketplace-journeys.mjs` exercises merchant profile/offer publication, buyer request privacy, seller quotation, buyer/seller negotiation, participant permissions, accepted-deal audit events, GroupBuy interest versus commitment and expiry, and expired-listing suppression through the real HTTP/tRPC API. It requires three distinct authenticated sessions and **writes persistent records**. It is not safe for the Manus Preview or the managed database shared with production.

Provision a dedicated disposable staging app and separate isolated database, plus three fresh test accounts (buyer, seller, merchant). Obtain each `webdev_app_session` cookie securely and expose it only to the test process as an environment variable; never commit cookie values or paste them into source. Then run from the project directory:

```sh
DUODEAL_E2E_BASE_URL=https://staging.example.test \
DUODEAL_E2E_ALLOW_WRITES=1 \
DUODEAL_E2E_DATASET_CONFIRMATION=I_CONFIRM_DISPOSABLE_ISOLATED_TEST_DATABASE \
DUODEAL_E2E_FRESH_ACCOUNTS=1 \
DUODEAL_E2E_BUYER_COOKIE='webdev_app_session=...' \
DUODEAL_E2E_SELLER_COOKIE='webdev_app_session=...' \
DUODEAL_E2E_MERCHANT_COOKIE='webdev_app_session=...' \
pnpm test:e2e:marketplace
```

The script blocks localhost and Manus-managed Preview origins, requires explicit write/dataset/fresh-account confirmations, and never prints cookies. It creates uniquely named records and **does not delete them**; use only a disposable database and reset its snapshot separately after the run. The short GroupBuy expiry check waits about 32 seconds. This harness cannot verify live payments, supplier verification, fulfilment, or human Deal Desk assignment.

## Authentication and authorization

Manus OAuth is the application sign-in provider. Protected procedures derive their actor from the validated `ctx.user`; they do not accept a user ID supplied by the browser. Marketplace offers and supplier-safe request briefs are public reads. Personal deals, profile creation, offer/request creation, joining a group, sending quotations/messages, AI suggestions, and acceptance decisions require sign-in. The request’s buyer is the only participant who can accept or reject a quotation.

Before production use, add formal organization membership and delegated purchasing permissions, administrator review tools, MFA policy for privileged roles, privacy/consent workflows, secure verification-document storage, audit retention controls, rate limits, abuse prevention, backups, and formal security testing.

## AI and authority limits

The DealMaker endpoint uses the project-scoped Manus API service (`MANUS_API_URL` and `MANUS_API_KEY`) on the server only. Credentials are not included in browser code. An AI output is a text draft, not an offer, counteroffer, or transaction acceptance; a participant must manually send it. The current MVP does not execute automatic acceptance and does not fully implement participant-defined minimum/maximum/counteroffer authority policies. That authority workflow, evaluation, abuse controls, and legal review are required before autonomous negotiation is considered.

## Not connected in this MVP

Production payment processing/confirmation, commissions, settlement and refunds, real merchant identity verification, document uploads, logistics and tracking, tax/customs/Incoterms, multi-language localization, exchange-rate feeds, analytics/reporting, inventory/accounting integrations, human deal-desk assignments, admin investigations, and country activation are not live services. A PayPal sandbox-only checkout path is implemented for isolated testing, but has not completed buyer approval, capture, and verified webhook confirmation. No escrow or customer-funds custody is provided.

The roadmap is to add human review and compliance controls; complete production-grade payment-provider approval, merchant onboarding, settlement/refund, and operational controls without holding customer funds; complete participant-controlled negotiation limits and administration; and activate new countries only after commercial evidence on demand, suppliers, payment, logistics, regulation, and language readiness.

## Product design

The interface uses a global-commerce visual language: deep maritime navy, warm globe-gold accents, cool porcelain surfaces, Manrope interface type, and Newsreader editorial headings. The transparent globe-and-orbit logo anchors the brand. Desktop uses a persistent workspace rail and responsive working canvas; mobile uses compact bottom navigation. Reduced-motion preferences are respected. Country and currency remain set per deal; the visual rebrand does not change marketplace behavior.

### PayPal sandbox checkout (test-only)

A minimal **sandbox-only** Orders v2 checkout is shown in the accepted quotation thread to that request’s buyer. It displays the amount/currency calculated from the acceptance’s immutable terms and requires a separate explicit payment-consent checkbox. The browser sends only the trusted loaded acceptance ID and consent; the server enforces buyer ownership and independently recalculates amount from stored accepted terms. The authenticated order-creation route has been exercised against PayPal Sandbox and a disposable loopback database: a test acceptance produced a USD 27.95 order, matching PayPal’s own order retrieval, and retry returned the same order. Unauthenticated and cross-account access were rejected. The order remains `CREATED` and was not approved or charged. The buyer approval, capture, and verified signed webhook completion path therefore remain unverified. Neither redirect nor capture response means paid: only a valid signature-verified webhook can mark the durable local record completed. This is sandbox test functionality, not production checkout.

Configure `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` in Webdev **Development** secrets for a dedicated sandbox test app. Before running buyer approval/capture/webhook tests, register a sandbox webhook and configure its ID as `PAYPAL_WEBHOOK_ID`, plus set `PAYPAL_APP_ORIGIN` to the trusted HTTPS origin of the isolated app. Do not point write tests at the Webdev managed database: it is shared by development and production. Keep sandbox callbacks and test fixtures on a disposable isolated database. Order creation fails closed until `PAYPAL_WEBHOOK_ID` is set, and return-origin configuration fails closed unless a trusted HTTPS origin is configured. Checkout fails closed unless accepted tax treatment is inclusive/not-applicable and a delivery charge (including explicit zero) is present; seller quotation entry collects these fields and the buyer sees when terms are unresolved. The implementation hardcodes `https://api-m.sandbox.paypal.com`; it has no live-host option and must not be pointed at production credentials/data. Migration `0006_paypal_sandbox_payments.sql` records buyer consent, immutable accepted amount/currency, provider order and status, and deduplicated webhook IDs. No commission, split, payout, escrow, refunds, tax calculation, fulfilment, or supplier settlement is implemented. Do not create production config or run a production migration/publish/live charge.
