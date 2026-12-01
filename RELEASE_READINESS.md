# DUODEAL production release readiness

**Status: NOT AUTHORIZED / NOT READY FOR PRODUCTION RELEASE**
**Prepared:** 1 December 2026
**Scope:** Release preparation only. No production publish, production migration, or production data write was performed.

## Control state

- Webdev `publishing.auto_publish` is **false** (confirmed by a fresh configuration read after update). A canonical `main` checkpoint will therefore not automatically deploy. This is a containment setting, not production-release authorization.
- Production publication remains a separate, explicit action. Do not call the Publish operation, run production migrations, or otherwise promote an application version until the release gates below have evidence and the user explicitly authorizes the production release.
- Webdev's current canonical repository provider is Manus. The active `origin` points to the Manus-managed canonical project repository, not to `musamkhize2/DUODEAL`. Candidate checkpoint is `5509175df7bb94dd7f332c5b29d0f81ba466a076`; public GitHub `main` was observed at `8edfcf796d8bea4e0349270789b771a031b26757`. These branches have no common ancestor. No GitHub push was attempted; do not force-push or merge unrelated histories as an automatic sync. Preserve public visibility and resolve the source-of-truth/history reconciliation deliberately before release.

## Pipeline configuration inspected

- Webdev project has `features.server=true` and `features.database=true`.
- Container configuration is declared with `Dockerfile` and health path `/api/health`.
- `Dockerfile` pins Node 22 and pnpm 10.18.0, installs via frozen lockfile, runs `pnpm build`, and starts `dist/index.js` on port 3000.
- The application listens on `PORT` (default 3000) and `/api/health` responds with `{ status: "ok" }`. This is a process liveness check only; it does not verify database connectivity, schema compatibility, or business dependencies.
- The current Preview command is `pnpm dev:staging`, with the fail-closed staging database wrapper. Preview configuration is not evidence that the published container has safe production runtime variables or production database credentials.
- `drizzle/0003_groupbuy_threshold_commitment.sql` has been applied only to the verified staging database. The app build, TypeScript check, unit tests, and staging request-idempotency/GroupBuy trigger tests passed in this task. Those checks do not establish full Phase 2 acceptance.

## Release gates (all must pass before authorization is requested)

1. **Product/legal readiness:** Obtain legal review and approval of the threshold-triggered GroupBuy language and all commercial terms. Define permitted commitment changes/withdrawals, cancellations, expiry boundary ordering, and participant notification content. Do not describe a trigger as payment or guaranteed fulfilment.
2. **Transaction/integration readiness:** Add and pass staging coverage for concurrent participant joins, duplicate simultaneous submissions, expiry/cancellation races, failed writes/rollback, quantity reconciliation, notification delivery, and replay/error cases. Prove that participants actually receive threshold notifications; an audit event alone is not a notification.
3. **Authenticated journey/security readiness:** Run the existing write-enabled journey harness only against a disposable isolated staging app/database and distinct fresh authenticated accounts. Complete buyer, seller/merchant, GroupBuy, quotation/acceptance, expiry, privacy, cross-account authorization, and unauthorized-modification coverage. Do not use simulated identities or production data.
4. **Operations readiness:** Document and exercise production backup/restore, monitoring, incident escalation, owner/on-call responsibility, deployment history, and rollback. The database is on a shared managed MySQL service at the physical-service level; logical environment isolation does not make production experimentation acceptable.
5. **Repository/build readiness:** Review the complete diff and secret scan; verify the exact candidate commit in the Manus canonical repository and its intended synchronization to public `musamkhize2/DUODEAL`. Ensure no test accounts, customer data, credentials, tokens, or cookies are in tracked files. Re-run checks against the candidate commit.
6. **Production schema/runtime readiness:** Confirm production database identity and least-privilege credentials without writing. Review a production migration plan, backward compatibility, backup point and recovery procedure. Apply migration 0003 to production only after explicit production-release authorization; it has not been applied there. Verify production runtime secrets/database configuration through the authorized deployment configuration, not by assuming Preview values carry over.
7. **Final explicit authorization:** After gates 1–6 have evidence, present the exact candidate commit, migration(s), release target, and material known limitations. Obtain explicit user authorization for production migration and publication. Authorization to prepare, test staging, commit, or sync source is not authorization to release.

## Controlled release sequence after authorization

1. Freeze the candidate commit; fetch and integrate current canonical `main`; run the complete approved test/build/security checks on the resulting exact commit.
2. Verify the separately maintained public GitHub mirror and documented source-of-truth relationship. Make no deployment decision based solely on the GitHub default branch.
3. Take and verify the authorized production backup; record the restore point and release operator.
4. Apply only the reviewed additive production migrations using the approved production procedure. Do not run test data, destructive experiments, or staging reconciliation helpers against production.
5. Publish the exact approved canonical checkpoint explicitly (auto-publish remains off unless the user separately requests changing it). Record the publish result and deployed version.
6. Run post-release smoke checks: health/liveness, authenticated sign-in and core access control, selected safe read paths, database-backed health/compatibility check, logs/error rate, and customer-notification verification. Avoid creating real commercial commitments without an explicitly approved operational test plan.
7. If checks fail, stop further rollout. Follow the approved app rollback and database recovery procedure. Since migration 0003 is additive, do not destructively reverse schema changes as a routine app rollback; assess compatibility and restore data only under the incident procedure.

## Authorization record template

Complete only after all gates are satisfied:

- Candidate canonical commit SHA:
- GitHub mirror commit SHA and visibility check:
- Production migration(s) and reviewed checksum:
- Backup/restore point and verified recovery evidence:
- Test/security/operations evidence links:
- Legal approval reference:
- Release target and operator:
- Known limitations accepted:
- Explicit user authorization and timestamp:

A blank or incomplete authorization record means **do not release**.
