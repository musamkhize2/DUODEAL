# Deal-Collective production readiness

**Status: participant notification gap closed with isolated evidence; production release remains unauthorized**
**Reviewed:** 27 December 2026
**Purpose:** Sequentially close verified readiness gaps. This is preparation only; production publication, production migrations, and production data writes remain prohibited until the final release gates are met and separately authorized.

## 1. Current control state

- Webdev `publishing.auto_publish` was verified **false** at revision 2 before this implementation step. Routine canonical checkpoints will not deploy automatically. This is a temporary release-safety control, not production-release authorization.
- No production publish, migration, or data write was performed in this readiness step. The owner reported on 27 December that the Preview query errors resolved after the prior guarded staging migration.
- The canonical repository provider remains Manus. Public GitHub `musamkhize2/DUODEAL` is a separate repository with a previously observed unrelated history. Do not force-push, merge unrelated histories, or treat the public GitHub branch as the canonical release source. Reconcile the intended source-of-truth relationship before release.
- Canonical source baseline before this work is commit `30cf9ab` (`Rebrand marketplace and harden idempotent deal writes`). The tested notification candidate is pushed to public GitHub on `manus/gap-in-app-notifications-2026-12-27` at `c4c9fa0cefff42c7509934fc14582d5931a3d0f2`. Public `main` remains unchanged at `8122d24549189894638998d9dbb007e1c770258c`; the histories remain unrelated, so this branch is not merged, deployed, or treated as the canonical release source. Reconcile the intended source of truth before integration.

## 2. Evidence completed in this step

- **TypeScript:** `pnpm check` passed.
- **Unit and integration suite:** all **29/29 tests passed** against a freshly initialized, temporary loopback-only MariaDB instance in the sandbox. All six migrations (`0000`–`0005`) were applied from an empty database. The seven DB-backed cases include the prior request/quotation/GroupBuy tests plus notification recipient eligibility, recipient-only reads, idempotent mark-read replay, and full rollback when notification insertion fails. The server and data directory were removed after the run.
- **TypeScript and build:** `pnpm check` and `pnpm build` passed. Existing non-fatal build warnings remain for `/api/platform/config.js` bundling and the main client JavaScript chunk exceeding Vite's 500 kB advisory threshold.
- **Isolation boundary:** an ordinary no-database run passed **22 tests** and skipped the seven DB cases. The complete DB-backed run used a separate disposable MariaDB bound only to `127.0.0.1`; no staging or production database was used or changed.
- **Migration scope:** migration `0005` adds only the recipient-scoped notification table, constraints, foreign keys, and inbox index. The missing `0004` Drizzle snapshot was restored locally to match the already committed `0004_write_idempotency.sql`; after repair, `drizzle-kit generate` reported no further schema changes. This fresh-database replay does not prove an existing managed database's migration history or production compatibility; verify that history read-only before release planning.

## 3. Open production gates

1. **Product and legal:** Obtain qualified legal review and approval of GroupBuy and commercial terms. Decide permitted quantity changes and withdrawals, cancellation authority, expiry boundary ordering, and confirmation rules; review the implemented notice copy. A threshold trigger/notice is not payment or guaranteed fulfilment.
2. **Transaction and integration:** In-app threshold notification insertion is atomic with the state transition and passes recipient/privacy/read-replay and injected-failure rollback tests. Still add isolated expiry-versus-join/cancellation boundary-race coverage and final quantity reconciliation evidence. Email, SMS, push, and offline delivery are not implemented and must not be represented as available.
3. **Authenticated journeys and security:** Run the guarded buyer, seller/merchant, quotation/acceptance, GroupBuy, expiry, privacy, cross-account permission, and unauthorized-modification journeys using distinct fresh authenticated accounts against a disposable isolated app/database. No such full real-account journey evidence is recorded yet. Do not use production/customer data or simulated identities as a substitute for the required acceptance.
4. **Operations:** Document and exercise backups and restore, monitoring/alerting, incident escalation, accountable owner/on-call coverage, deployment history, and application/database rollback. Verify health and database compatibility separately; `/api/health` currently proves process liveness only.
5. **Repository and build:** Review the exact candidate diff, run secret/data hygiene checks, and re-run agreed checks against the final candidate. Reconcile the Manus canonical repository with the public GitHub mirror and preserve its public visibility unless the owner decides otherwise. Do not attempt a history rewrite or force-push.
6. **Production schema and runtime:** Read-only verify the production database identity, migration history, runtime configuration, and least-privilege permissions. Review migration checksums, backward compatibility, backup point, and recovery sequence. Never assume Preview/staging environment variables apply to the published container. Production migrations must wait for final explicit release authorization.
7. **Final release authorization:** After gates 1–6 have evidence, present the exact candidate commit, migrations/checksums, target, backup/restore evidence, tests, limitations, and operational owner. Obtain a separate explicit authorization for production migration and publication.

## 4. Next step in the sequence

Continue with the remaining gate 2 work using the disposable MariaDB method already proven to work: expiry-versus-join/cancellation boundary races, then final quantity reconciliation. The participant in-app notification gap is closed for this step. Do not switch to the managed staging database for write tests while isolated testing remains available; do not add email/push scope without a separately implemented delivery provider and evidence.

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
