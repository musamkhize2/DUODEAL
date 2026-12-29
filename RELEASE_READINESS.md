# Deal-Collective production readiness

**Status: notification and GroupBuy concurrency/quantity gaps closed; PayPal sandbox order creation verified, but approval/capture/webhook completion and production release remain unverified/unauthorized**
**Reviewed:** 29 December 2026
**Purpose:** Sequentially close verified readiness gaps. This is preparation only; production publication, production migrations, and production data writes remain prohibited until the final release gates are met and separately authorized.

## 1. Current control state

- Webdev `publishing.auto_publish` was verified **false** at revision 2 before this implementation step. Routine canonical checkpoints will not deploy automatically. This is a temporary release-safety control, not production-release authorization.
- No production publish, migration, or data write was performed in this readiness step. The owner reported on 27 December that the Preview query errors resolved after the prior guarded staging migration.
- The canonical repository provider remains Manus. Public GitHub `musamkhize2/DUODEAL` is a separate repository with a previously observed unrelated history. Do not force-push, merge unrelated histories, or treat the public GitHub branch as the canonical release source. Reconcile the intended source-of-truth relationship before release.
- Canonical source baseline before this work is commit `30cf9ab` (`Rebrand marketplace and harden idempotent deal writes`). The tested candidate branch is `manus/gap-in-app-notifications-2026-12-27`; this step adds isolated GroupBuy race and reconciliation coverage. Public `main` remains unchanged at `8122d24549189894638998d9dbb007e1c770258c`; the histories remain unrelated, so the candidate is not merged, deployed, or treated as the canonical release source. Reconcile the intended source of truth before integration.

## 2. Evidence completed in this step

- **TypeScript:** `pnpm check` passed.
- **Unit and integration suite:** all **31/31 tests passed** against a freshly initialized, disposable loopback-only MariaDB instance in the sandbox. All six migrations (`0000`–`0005`) were applied from an empty database. The nine DB-backed cases include request/quotation/GroupBuy integrity, notification recipient eligibility/privacy/read replay/rollback, an expiry-versus-join row-lock race, and a concurrent pre-threshold withdrawal versus threshold commitment. In the race test, the join blocked behind the group lock and was rejected after the deadline moved into the past. In the competing withdrawal/commit test, the operation that acquired the row lock first determined the valid outcome; `currentQuantity` matched the sum of committed member quantities, and threshold events, trigger timestamps, and notices were consistent with whether the target was reached. The disposable server and data directory were removed after the run.
- **Build:** `pnpm build` passed. Existing non-fatal warnings remain for `/api/platform/config.js` bundling and the main client JavaScript chunk exceeding Vite's 500 kB advisory threshold.
- **Isolation boundary:** an ordinary no-database run previously passed **22 tests** and skipped the then-seven DB cases. The complete suite used a separate disposable MariaDB bound only to `127.0.0.1`; no staging or production database was used or changed. The recommended `manus-webdev-test` runner was unavailable because `tidb-server` is not installed, so the established local MariaDB path was used instead.
- **Migration scope:** migration `0005` adds only the recipient-scoped notification table, constraints, foreign keys, and inbox index. The missing `0004` Drizzle snapshot was restored locally to match the already committed `0004_write_idempotency.sql`; after repair, `drizzle-kit generate` reported no further schema changes. This fresh-database replay does not prove an existing managed database's migration history or production compatibility; verify that history read-only before release planning.

## 3. Open production gates

1. **Product and legal:** Obtain qualified legal review and approval of GroupBuy and commercial terms. Decide permitted quantity changes and withdrawals, cancellation authority, expiry boundary ordering, and confirmation rules; review the implemented notice copy. A threshold trigger/notice is not payment or guaranteed fulfilment.
2. **Transaction and integration:** Isolated tests now cover expiry-versus-join row-lock ordering, pre-threshold withdrawal versus threshold commitment, aggregate-to-member quantity reconciliation, and consistency of threshold events and notifications. The race paths pass against disposable MariaDB, as do notification recipient/privacy/read-replay and injected-failure rollback tests. The policy and legal meaning of cancellation/withdrawal still require qualified review; these tests establish implementation behavior, not legal approval. Email, SMS, push, and offline delivery are not implemented and must not be represented as available.
3. **Authenticated journeys and security:** Run the guarded buyer, seller/merchant, quotation/acceptance, GroupBuy, expiry, privacy, cross-account permission, and unauthorized-modification journeys using distinct fresh authenticated accounts against a disposable isolated app/database. No such full real-account journey evidence is recorded yet. Do not use production/customer data or simulated identities as a substitute for the required acceptance.
4. **Operations:** Document and exercise backups and restore, monitoring/alerting, incident escalation, accountable owner/on-call coverage, deployment history, and application/database rollback. Verify health and database compatibility separately; `/api/health` currently proves process liveness only.
5. **Repository and build:** Review the exact candidate diff, run secret/data hygiene checks, and re-run agreed checks against the final candidate. Reconcile the Manus canonical repository with the public GitHub mirror and preserve its public visibility unless the owner decides otherwise. Do not attempt a history rewrite or force-push.
6. **Production schema and runtime:** Read-only verify the production database identity, migration history, runtime configuration, and least-privilege permissions. Review migration checksums, backward compatibility, backup point, and recovery sequence. Never assume Preview/staging environment variables apply to the published container. Production migrations must wait for final explicit release authorization.
7. **Final release authorization:** After gates 1–6 have evidence, present the exact candidate commit, migrations/checksums, target, backup/restore evidence, tests, limitations, and operational owner. Obtain a separate explicit authorization for production migration and publication.

## 4. Next step in the sequence

Gate 2's current expiry/join and withdrawal/threshold race coverage plus quantity reconciliation have been added and passed in the disposable database suite. Next, proceed to the guarded isolated authenticated buyer/seller/merchant journeys and security checks. Policy/legal review, operations/recovery evidence, read-only managed schema/runtime verification, source-of-truth reconciliation, and final explicit release authorization remain open. Do not switch to the managed staging database for write tests while isolated testing remains available; do not add email/push scope without a separately implemented delivery provider and evidence.

## 5. Controlled release sequence after all gates

1. Freeze the exact candidate; fetch/integrate current canonical `main`; run the complete approved validation on that exact commit.
2. Verify the public GitHub mirror and source-of-truth decision without changing visibility or rewriting history.
3. Take and verify the authorized production backup and record the restore point and release operator.
4. Apply only reviewed additive production migrations using the authorized production procedure.
5. Publish the exact approved checkpoint explicitly with auto-publish still off; record the deployed version and result.
6. Run approved post-release smoke checks for process health, database/schema compatibility, sign-in, authorization, safe reads, logs/errors, and notification delivery. Do not create real commercial commitments without a separately approved operational test plan.
7. If checks fail, stop rollout and follow the approved recovery plan. Do not destructively reverse additive migrations as routine application rollback.

## Authorization record

Complete only after every gate above has evidence:

- Candidate canonical commit:
- Public GitHub mirror commit and visibility check:
- Production migration(s) and reviewed checksums:
- Backup/restore point and verified recovery evidence:
- Test, security, legal, and operations evidence:
- Release target and accountable operator:
- Known limitations accepted:
- Explicit production migration and publication authorization with timestamp:

A blank or incomplete authorization record means **do not release**.

## PayPal sandbox-only implementation note (29 December 2026)

An additive, test-only PayPal Orders v2 path now exists. The server accepts checkout only from the authenticated buyer named on an existing quotation acceptance and requires a separate `consent: true` action. Amount and currency are derived from the immutable acceptance terms; client-supplied amounts are ignored. Stable `PayPal-Request-Id` values protect order/capture retries, while durable payment rows are unique per acceptance. The order/capture endpoints are hard-wired to the PayPal sandbox host. The webhook route consumes raw request bytes and asks PayPal's sandbox verification endpoint to validate transmission headers against the configured sandbox webhook ID before applying idempotent events. The redirect/capture response does not mark a local record paid; only a verified matching completed-capture event does. Return/cancel URLs use a trusted configured HTTPS Development origin rather than the request Host header. Checkout fails closed when tax treatment or delivery charge is unresolved; explicit delivery charges are included in the amount.

The buyer-facing accepted-quotation panel offers separate explicit-consent checkout to the accepting buyer and shows the server-derived amount/currency. Order and capture calls are pinned to PayPal sandbox. Only a verified, amount-matched webhook marks a payment completed. Unit tests cover sandbox host, amount validation, currency, consent, and idempotency. This continuation exposed and fixed an Express middleware-order defect: order/capture routes were registered before JSON parsing, which made checkout consent unreadable. The PayPal routes are now registered after the global JSON/urlencoded parsers while the webhook raw-body parser remains first. After the fix, `pnpm check` and `pnpm build` passed; the final local loopback run passed **36/36 tests**, including all nine database-backed cases, after migrations `0000`–`0006` were applied to a fresh disposable schema.

Against a freshly migrated, disposable loopback MariaDB and the isolated app listener, authenticated HTTP order creation succeeded against PayPal Sandbox. PayPal independently returned USD 27.95 for the accepted test terms, and retry returned the same order/payment IDs. Missing consent and unauthenticated requests were rejected; buyer status was readable by the buyer and returned 404 to a different account. The provider order remains `CREATED`; it was not buyer-approved, captured, or charged. An existing PayPal Developer login was unavailable in the isolated browser, so actual payer approval/capture and a provider-verified completion webhook have not been run. The temporary webhook subscription was deleted, the disposable schemas/data were removed, and the ordinary staging Preview command was restored and health-checked. Do not configure the sandbox webhook against the shared managed database. No live endpoint, production data, publish, production migration, or charge was used. No marketplace split/payout, escrow, refunds, or fulfilment capability is claimed. Production remains unauthorized.

Official provider references: [Orders v2](https://developer.paypal.com/api/orders/v2), [Webhooks](https://developer.paypal.com/api/rest/webhooks), [Webhook simulator](https://developer.paypal.com/api/rest/webhooks/simulator), and [Simulate webhook event API](https://developer.paypal.com/api/webhooks/v1/simulate-event-post). PayPal documents mock simulator messages as non-transactional; they cannot substitute for a real approved sandbox order and verified capture webhook.
