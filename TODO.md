# DUODEAL implementation outcomes

## Approved decision/status note
The approved Phase 2 specification supersedes conflicting earlier decisions: deal requests are private by default; qualifying GroupBuy commitments trigger automatically at target only for participants who explicitly accepted the disclosed terms; `musamkhize2/DUODEAL` remains public. GroupBuy consent capture, accepted-terms snapshots, trigger timestamps, committed status and atomic threshold event are implemented; migration 0003 is applied to verified staging. Passing staging evidence currently covers interest exclusion, consent rejection, qualifying participants' snapshots/trigger timestamps, one threshold event and idempotent replay after commitment. Actual participant notification delivery, deadline/race/withdrawal cases and legal review are not complete. Do not mark the corresponding broader Phase 2 outcomes complete based on this partial coverage.

## 1. Authenticated accounts and buyer/seller onboarding — in progress
- Use Manus OAuth as the account identity provider; preserve validated starter sessions and show a logged-out state until identity is confirmed.
- Support an individual or business persona and let a user create/manage a merchant profile; business accounts awaiting review must be labelled pending, not verified.
- Every private operation must use the authenticated session as its actor, enforce ownership or membership, validate inputs on the server, and never trust a client-supplied user ID.

## 2. Marketplace discovery and seller offers — in progress
- Provide a searchable marketplace for products, services, wholesale offers, retail offers, clearance inventory, and commercial opportunities.
- Support search/filtering, category navigation, quantity-based pricing, supplier profiles, product specifications, delivery options, published status, direct enquiry, and quotation actions.
- Allow sellers to create and manage offers with description, quantity available, minimum order, price/volume tiers, location, delivery terms, and expiry; private seller controls must be owner-protected.
- Public discovery may expose published offer fields only. Store transaction currency separately from display formatting and capture country/region without restricting future markets.

## 3. Buyer deal requests — in progress
- Allow a buyer to submit product/service, description/specifications, quantity, preferred location, delivery requirements, target price, optional maximum authorised price, required delivery date, and whether group purchasing is acceptable.
- Validate and persist the request; make the request visible only according to its public/private status and permissions.
- Show the owner’s active requests and any related quotations, negotiations, statuses, and transaction stage in My Deals.

## 4. GroupBuy and demand aggregation — in progress
- Allow a buyer to create a group purchase or join a compatible existing group, set participation limits, and view combined quantity and progress toward target quantity.
- Show the qualifying target, declared quantity, price, currency, deadline, delivery/charges, cancellation terms and post-threshold terms before submission. Interest is non-binding. A participant who explicitly accepts the disclosed threshold terms and submits a qualifying quantity is committed automatically when the qualifying target is reached; interest alone never triggers a commitment. Do not imply payment or guaranteed fulfilment.
- Record each authenticated participant and their quantity/commitment status. Prevent joining outside the group’s allowed state or after its deadline.
- Only mark a deal ready for participant confirmation when its configured minimum conditions are met; do not initiate a payment or imply funds are held.

## 5. Quotations, negotiation and proposal authority — in progress
- Allow suppliers to receive compatible purchase requests and submit quotations/counteroffers; show buyer and seller communication, negotiation deadlines, offer/counteroffer history, and delivery/payment terms where available.
- Store an auditable record of material negotiation events and show it in a dedicated negotiation workspace.
- Represent target price, buyer maximum authorised price, seller minimum selling price, permitted counteroffer range, and human-approval requirements where provided.
- AI may produce bounded, non-binding negotiation suggestions only from the current deal facts and authorized limits. Label these as AI-assisted; do not let AI send, accept, or create a legally binding commitment.
- Participants must explicitly accept or reject a proposal. A legally binding transaction is never created without explicit participant acceptance; preserve an event record of that choice.
- Provide an explicit human deal-desk handoff affordance for complex negotiations.

## 6. Seller/merchant hub — in progress
- Give business sellers a merchant profile, offer management, quotation management, enquiries, and a view of relevant activity.
- Reflect the PRD’s volume discount and clearance/surplus use cases without implying live inventory integrations, verified suppliers, or approved merchants unless those services exist.
- Do not claim affiliate suppliers are independent; any future affiliated participation needs visible disclosure and the same marketplace rules.

## 7. Trust, fees, payment and fulfilment boundaries — in progress
- Show payment as an integration-required capability; do not collect or hold customer funds, invoke a real checkout, or represent that settlement or refund processing has occurred.
- Show merchant verification as pending review unless actually reviewed; do not call demo/example listings verified suppliers.
- Do not represent shipping, customs, tax calculation, insurance, returns, or delivery tracking as live integrations.
- If displaying a commission or fee, make it an explicitly configured/example value and disclose it before any simulated transaction conclusion.
- Preserve the PRD’s requirement that the platform does not independently hold customer funds or operate an unlicensed payment service.

## 8. Responsive workspace and clear interaction states — in progress
- Provide Overview, Marketplace, Deal Requests, GroupBuy, My Deals, Negotiation Centre, and Merchant Hub in a responsive desktop/mobile workspace.
- Forms validate required inputs and show success/error feedback; search/category filters and core actions work against the database-backed flows.
- Provide loading, empty, error, and logged-out states without fabricating successful persistence or login.
- Preserve the DUODEAL position “Better Deals. Mutual Value.” and a polished visual identity consistent with the design plan.

## 9. Technical, security and delivery documentation — in progress
- Add additive Drizzle schema/migration changes for marketplace domain records; do not drop or rewrite existing user tables/data.
- Use typed server procedures and ownership-aware reads/writes; preserve the existing health endpoint and auth flow.
- Do not insert unrequested seed/test records into the shared managed database. Avoid testing that writes/deletes managed user data.
- Keep `public/manus-routes.json` synchronized with all actual page routes.
- Document developer setup, OAuth/authentication, data model, migrations, workflows, authorization boundaries, AI limits, non-live payment/verification/logistics requirements, and the roadmap in `README.md`.


# Phase 2 — Transaction integrity, testing and launch readiness

## 10. Isolated development, staging and production environments — in progress
- Establish three clearly identified environments: Development for feature development and controlled test data; Staging for integration and acceptance testing/full simulated commercial workflows; Production for live application and authorised live activity only.
- Staging must use a database demonstrably separate from production. The staging database must contain no live customer information unless specifically authorised and appropriately protected.
- Provision a separate staging database; configure separate environment variables and credentials; verify database connection strings before any test writes; create a repeatable migration process; provide a controlled method for resetting staging test data; ensure staging cannot accidentally connect to production; document environment URLs and deployment procedures.
- Existing E2E harness must refuse to run unless all required safety conditions are met: explicit permission to write test data; confirmation that the dataset is isolated; fresh authenticated test accounts; a permitted staging origin; valid session credentials.
- Current platform fact: the Webdev project has one project-scoped managed MySQL service shared by development and published production. Use separate empty database schemas on that service and different least-privilege database users for development and staging; do not copy production data. The current wrapper deterministically derives environment-scoped passwords with HMAC-SHA-256 from the managed DSN password and environment context; these are not independently supplied protected credentials. This limits credential separation: anyone who obtains the managed DSN password and derivation context can reproduce the scoped passwords, and rotation of the managed password changes them. Staging is not a separate physical database server. Document this limitation and do not claim physical-service isolation.
- Production keeps the platform-managed production database and must not receive staging credentials. The staging app process must receive only the scoped staging connection; the development app process must receive only the development connection. Database identity checks must prove expected schema and user and refuse unknown or production targets before writes.

## 11. Repository ownership, review, synchronization and release controls — in progress
- Document the relationship between the Manus-managed canonical repository, public GitHub repository `musamkhize2/DUODEAL`, and deployed application. Current known references: GitHub snapshot `8edfcf7`; Manus checkpoint `9f25fa9`. Do not assume the repositories automatically synchronize.
- Identify the authoritative source of code; where developers make changes; how changes are reviewed and committed; how changes reach GitHub; how changes are deployed; and how a previous stable release is restored.
- Explicitly confirm whether GitHub should remain public or become private. Do not change its current public visibility without the user's explicit choice.
- Production release remains separately subject to explicit authorization. Confirm deployment status positively and do not treat staging acceptance, a passing build, a unit test, a smoke test, or an automatic publication setting as proof of commercial readiness.

## 12. GroupBuy concurrency, aggregate integrity and duplicate-action protection — in progress
- Handle a GroupBuy membership change as one atomic operation: begin a transaction; lock the GroupBuy row or use an equivalent concurrency-safe mechanism; read current state; validate status/deadline and participant's existing membership; validate quantity; insert/update membership; recalculate or safely update aggregate quantities; record event; commit all changes together. Any failure rolls everything back.
- Use database constraints and transaction isolation appropriate to MySQL. Do not rely exclusively on pre-write application checks.
- Invariants: aggregate committed quantity equals the sum of qualifying membership quantities; no duplicate active membership where only one is permitted; a closed GroupBuy accepts no new commitment; participants cannot exceed permitted quantity/deal limits; failures leave no partially updated total; concurrent changes do not silently overwrite each other.
- Verify two simultaneous users joining produce correct totals; two simultaneous updates by one user cannot create duplicate memberships; concurrent commitments cannot exceed the limit; a failed membership write leaves membership and aggregate unchanged; repeated requests do not duplicate commitments; final aggregate reconciles to membership records.

## 13. Atomic multi-write commercial operations — in progress
- Review and make atomic wherever related records are modified: GroupBuy creation (GroupBuy and associated initial records); quotation creation (quotation and negotiation event); counteroffer (commercial terms and event); buyer acceptance (decision, quotation state and transaction history); buyer rejection (decision and history); GroupBuy membership change (membership, aggregate and event); deal cancellation (status and event).
- Each logical operation either completes successfully or leaves the database in its original consistent state.
- Simulated database failures must not leave partial commercial records; no quotation exists without required creation history; no accepted decision exists without the corresponding accepted quotation state; failed operations are safely retryable without duplicate records; related records remain consistent after rollback.

## 14. Concurrency-safe quotation and buyer-decision transitions — in progress
- Protect concurrent quotation/buyer decisions with database row locking or optimistic concurrency (version number/equivalent conditional update).
- A buyer decision succeeds only if the quotation remains eligible at commit time.
- Only one conflicting decision succeeds; the second returns a clear conflict; accepted decisions cannot be silently overwritten; rapid counteroffers cannot overwrite newer terms silently; the negotiation timeline records the final outcome.

Phase 2 implementation progress (2026-11-24): separate development and staging schemas/users were provisioned on the same managed MySQL service, each received the existing migrations, and verification found no user rows. Preview now starts via the staging wrapper and health/route-manifest checks succeeded. Initial Drizzle transactions with row locks cover GroupBuy creation/membership updates, quotation creation, counteroffers, and buyer decisions; decisions also use a conditional state update. `pnpm check`, `pnpm test` (6 existing tests), and `pnpm build` pass. These checks do not prove transaction concurrency or rollback behavior. GroupBuy event recording, idempotency keys, immutable quotation versions/acceptance snapshots, concurrency/failure tests and authenticated multi-user E2E remain outstanding; no staging E2E has been run. Production release remains separately authorized, and `publishing.auto_publish=true` must be reconciled before a production-triggering checkpoint.

## 15. Formal GroupBuy lifecycle, participant rules and immutable event history — in progress
- Distinguish Expression of interest (willingness to participate; not a binding purchase commitment) from Purchase commitment (participant explicitly confirms quantity and accepts applicable commercial terms). The interface must never present interest as a confirmed purchase.
- Document the commercial meaning of each recommended state: Draft (created, unpublished); Open (accepting interest and eligible commitments); Target reached (minimum achieved; awaiting final confirmation or deadline); Confirmation pending (participants must confirm final terms); Confirmed (applicable commitments confirmed); Fulfilment pending (payment/fulfilment process must commence); Completed (GroupBuy fulfilled); Expired (deadline passed without successful completion); Cancelled (authorised cancellation); Failed (required commercial conditions not achieved).
- Define whether quantity may increase/decrease; whether interest/commitment may be withdrawn; the deadline for commitment changes; what happens if a participant fails to confirm; what happens when/not when the target is reached; whether extension is allowed; and who may cancel. Disclose modification/withdrawal rules before commitment and retain a complete record of changes.
- Initial safe policy: interest remains non-binding. A purchase commitment is binding only after explicit acceptance of final commercial terms and satisfaction of applicable legal and payment conditions. No payment/legal conditions are currently integrated, so do not imply that an enforceable purchase, payment or fulfilment has occurred. GroupBuy commercial rules require governance approval before release.
- Add immutable history for created, published, participant joined, interest quantity changed, commitment submitted/changed/withdrawn, target reached, confirmation requested, participant confirmed, expired, cancelled and completed events. Each event carries event/group identifiers, actor, type, UTC timestamp, previous/new state, relevant quantity/terms, and correlation/request identifier where appropriate.
- Every material change appears in history; previous events cannot be overwritten; participants see relevant history; unauthorized users cannot see private participant information; displayed quantity agrees with qualifying member records.

## 16. Server-enforced expiry and UTC deadline handling — in progress
- Offers: expired offers disappear from active discovery, reject new transactions/enquiries where an active offer is required, remain in owner's authorized history, and show expired status.
- GroupBuys: expired groups reject new interest/commitments, prevent unauthorized closed-participation changes, retain participant/event history, and show correct closure reason.
- Deal requests: define and consistently check `requiredBy`; initial rule is no new active quotations after expiry unless buyer explicitly reopens or extends the request.
- Quotations: define validity; reject acceptance after expiry unless authorized renewal/extension is recorded.
- Store timestamps consistently, preferably UTC, and display using relevant user/transaction timezone. Enforce at server/API/database-operation level, not merely visual UI state.
- Test direct API attempts and UI behavior, including at/after deadline boundaries. Expired history remains available to authorized users and expiry never erases negotiation history.

## 17. Buyer-request visibility and supplier-safe privacy — in progress
- Add explicit visibility: Private (buyer and authorized DUODEAL personnel only); Matched suppliers (selected/matched suppliers); Public brief (sanitized summary discoverable by eligible suppliers). Default new requests to Private; buyer must actively choose supplier exposure or public brief. Buyer-request visibility policy requires governance approval before release.
- Supplier-facing data includes only fields needed to assess the opportunity. By default do not expose maximum authorized buyer price, contact details, internal negotiation instructions, private business information/documents, other supplier quotations, or private negotiation messages. Protect maximum buying price unless buyer explicitly authorizes disclosure.
- Test that new requests default private; suppliers cannot discover private requests; matched suppliers see only authorized fields; public briefs contain no protected buyer information; visibility changes are recorded; API responses are explicitly constructed rather than returning complete database rows; independent buyer/supplier accounts enforce the rules.

## 18. Complete commercial terms, immutable quote history and acceptance snapshots — in progress
- Support applicable proposal fields: product/service description and specifications; quantity; unit price; currency; tax treatment; delivery charges; delivery location; delivery date/schedule; payment terms; validity; other material conditions; supporting documents when required. Allow category-specific requirements without forcing irrelevant fields.
- Every material quotation change creates a new auditable event/version and retains original quotation, subsequent counteroffers, prior/revised terms, validity, acceptance/rejection, participant identity and timestamps. Counteroffers must not silently replace prior proposal history.
- On buyer acceptance, create an immutable snapshot identifying buyer, seller, deal request, exact accepted quotation/version, product/service, quantity, price/currency, tax treatment, delivery/payment terms, acceptance time and applicable conditions. Subsequent amendments are separate authorized amendments; never rewrite accepted terms.
- Every counteroffer has complete history; previous versions remain retrievable; acceptance identifies exact current version and rejects superseded versions; suppliers cannot alter accepted terms retrospectively; both parties can view applicable terms; authority and timestamps are recorded. Negotiation authority rules require governance approval before release.
- Deal Twin MVP (2026-12-16): buyers can compare same-request, same-currency quotations and rank by stated unit price, stated delivery days, or quantity coverage. Expired/closed quotations cannot be surfaced as the leader; other currencies are kept separate; missing fees and detailed terms are not inferred. This is not landed-cost analysis and does not replace review of the source quote or negotiation history. Broader material-term comparison and acceptance/version integration remain outstanding.

## 19. Authentication, authorization, privacy and security verification — in progress
- Test Individual buyer, individual seller, business buyer, business seller, DUODEAL dealmaker and DUODEAL administrator roles; one account may act as buyer and seller where permitted.
- Every protected server procedure derives actor identity from authenticated session; never trust a client-supplied user ID.
- Enforce: buyers manage own requests; sellers manage own offers; suppliers access only requests/quotations authorized to them; negotiation history is participant-restricted; only buyer/authorized representative accepts or rejects; merchant records belong to authorized owners/staff; administrative access is separately authorized/audited; Deal Desk permissions are limited to assigned work.
- Test unauthenticated API access; cross-user record/identifier access; seller access to buyer-only pricing; buyer modification of seller quotations; unrelated negotiation-history reads; accepted-quotation tampering; another merchant's private data; expired sessions; invalid/manipulated payloads; repeated action submission.
- Review/document session handling, OAuth/password security, MFA only where supported, role controls, input validation, sensitive-procedure rate limiting, common web attacks, DB credential/secret handling, audit trails, backup/recovery. No unauthorized user may read/modify protected commercial records through API or UI. Classify every finding, fix and retest security issues.

## 20. Authenticated end-to-end buyer, seller, merchant and lifecycle journeys — in progress
- Use `scripts/e2e/marketplace-journeys.mjs` as the foundation. Existing six automated tests are not sufficient. Create three distinct authenticated staging accounts (buyer, seller/merchant, second buyer or independent supplier); add administrator/Deal Desk identity only where required. Each uses a fresh authenticated session.
- Journey A merchant onboarding/offer: login; create business profile (pending verification); create/save offer; discovery reflects visibility/status; another user sees only permitted fields; owner can manage it. Pass only when persisted, displayed and ownership-protected.
- Journey B buyer request: login; create product/quantity/location/required-date request; choose visibility; save; only appropriate suppliers discover it; unauthorized suppliers cannot access private details; buyer can manage it. Pass only when data, visibility and permissions are correct.
- Journey C supplier quotation: supplier accesses authorized request, submits quotation with complete terms; buyer receives/views it; supplier sees own quote; unrelated users cannot. Pass only when linked/owned correctly.
- Journey D negotiation/counteroffer: buyer counteroffers/messages; supplier receives and revises; system preserves all versions; both authorized parties see history. Pass only when no historical proposal is lost or silently overwritten.
- Journey E buyer acceptance: buyer accepts valid quote; server validates authority/state/validity; accepted terms snapshot and acceptance event are stored; quote reaches correct state; conflicting later acceptance is rejected. Pass only with one consistent auditable accepted version.
- Journey F GroupBuy: buyer creates; multiple users express interest and submit eligible commitments; quantities aggregate; eligible changes work; target/deadline transition is enforced; relevant event histories are visible. Pass only when memberships, totals and lifecycle status agree.
- Journey G expiry: test offers, requests, quotations and GroupBuy expiry through UI and direct API. Pass only when no prohibited post-expiry action succeeds.
- Journey H unauthorized access: unrelated accounts attempt private requests, other quotes, histories, merchant records, participant information and buyer-only pricing. Pass only when each unauthorized action is rejected.
- Test reports identify test/workflow/environment/account aliases/expected and actual result/pass-fail/defect/evidence/retest. Never report E2E as passed when only syntax or a safety gate was exercised.

## 21. Concurrency, failure, retry and rollback verification — in progress
- On staging, deliberately simulate multiple users joining one GroupBuy concurrently; one user submitting simultaneous duplicate commitments; competing buyer decisions; rapid competing counteroffers; expiry racing an action; network retries.
- Simulate database unavailable during an operation; database failure after initial write; network interruption; client retry after timeout; invalid quote state; missing related rows; invalid quantity; expired session; duplicate requests.
- Preserve consistency; reject invalid transitions; avoid duplicate commercial actions; return meaningful user errors; log technical failures without exposing sensitive internals; allow safe retry where appropriate. A failed operation must never appear successful as a commercial commitment.

## 22. Deal Desk request readiness without false assignment claims — in progress
- The current Deal Desk function records a request for human assistance and does not assign actual staff. Do not present it as an operational staffed Deal Desk.
- Preserve fields: deal identifier, requesting participant, reason, request timestamp, priority if defined, status, and relevant negotiation reference. Proposed statuses: Requested, Awaiting review, Accepted for assistance, Assigned, In progress, Resolved, Closed.
- Assignment/staffing remains outside Phase 2 unless separately approved. UI must say assistance was requested, not that a dealmaker has been assigned.

## 23. Audit, observability, backups, incident response and release-readiness handover — in progress
- Technical logs record relevant failed API operations, auth/authz failures, DB transaction failures, state conflicts, expiry enforcement and unexpected server errors. Commercial audit covers offer creation/amendment; request creation/visibility; GroupBuy participation; quotations/counteroffers; acceptance/rejection; cancellation/expiry; administrative intervention.
- Never log passwords, session cookies, auth tokens, payment credentials, unnecessary personal information, or confidential negotiation content in general technical logs.
- Provide health endpoint; error-monitoring procedure; DB backup and recovery procedure; deployment history; rollback instructions; incident escalation procedure.
- Final handover includes updated source/migrations, technical change log, architecture/API/data-model docs, automated suite, E2E report, security/access-control report, concurrency/transaction report, known limitations, deployment and rollback instructions, staging acceptance evidence, and production release recommendation.
- Document excluded capabilities: no payment gateway/settlement/escrow, supplier identity/business-document verification, logistics/fulfilment/shipment tracking, customs, tax, refund processing, actual Deal Desk staffing, or fully autonomous AI negotiation. Do not imply UI/database fields make these services operational.
- Release gate: no unresolved critical/high-severity defects; current automated tests, typecheck, build, buyer/seller/merchant journeys, GroupBuy, negotiation/acceptance, expiry, unauthorized-access, concurrency, failure/retry, mobile and desktop checks have documented evidence. Repository ownership/sync, GitHub visibility decision, deployment status, backup/rollback, monitoring/incident plan and product limitations are documented. GroupBuy rules, request-visibility policy and negotiation authority are approved; release readiness is reviewed; production release is explicitly authorized.
