# DUODEAL Stripe Connect API and webhook specification

**Version:** Draft 0.1  
**Status:** Specification only. No Stripe integration, checkout, webhook registration, live payment, or production release is enabled by this document.

## 1. Purpose and scope

This specification defines DUODEAL’s application-facing API and event workflows for payment orders, multi-currency Checkout, Stripe Connect account readiness, refunds, and disputes. It is designed for the existing Express/tRPC server and MySQL database. The Stripe adapter remains behind the global provider-routing interface in [`global-multi-currency-routing.md`](./global-multi-currency-routing.md); other provider adapters can use the same DUODEAL order and payment state model.

DUODEAL must treat Stripe support as a transaction-level capability. Every route decision includes the buyer country, seller country, presentment currency, settlement and payout currencies, payment method, platform entity, connected-account state, and actual merchant of record (MoR). Unsupported combinations fail closed. The API never silently changes an accepted quote’s currency or price.

Quotation acceptance and GroupBuy commitment are not payments. Payment requires a separate payable order, final disclosed amount and currency, and explicit buyer action. A GroupBuy threshold event must never trigger an automatic charge.

## 2. Common API contract

Application mutations use authenticated tRPC procedures. The Stripe webhook is a separate public Express `POST` route because Stripe cannot provide a DUODEAL user session. No client procedure accepts a Stripe secret, arbitrary provider account ID, or client-computed payable amount.

### 2.1 Shared types

```ts
type CurrencyCode = string; // uppercase ISO 4217; validated against active provider capabilities
type Money = {
  amountMinor: string;      // signed or unsigned integer string; no JS floating point
  currency: CurrencyCode;
};

type FxQuoteView = {
  id: string;               // DUODEAL quote ID, not a client-created rate
  from: Money;
  to: Money;
  rate: string;             // decimal string
  fee?: Money;
  quotedAt: string;         // ISO-8601 UTC
  expiresAt: string;
  state: "available" | "accepted" | "expired";
};

type ApiError = {
  code: string;
  message: string;
  retryable: boolean;
  requestId: string;
  details?: Record<string, unknown>;
};
```

At all API boundaries, `amountMinor` is a string to avoid accidental precision loss in JavaScript and JSON clients. The server converts to Stripe minor units only after validating the currency exponent, provider limits, and amount. The accepted deal amount, buyer presentment amount, and seller settlement/payout estimate remain separate values.

All mutating procedures require a client-generated `idempotencyKey` with at least 8 characters and at most 100. DUODEAL scopes it to the authenticated principal and business operation, stores the request hash, and rejects reuse with different inputs. Provider requests use a durable server-generated idempotency key derived from the persisted attempt ID. Client keys are never used as the sole Stripe idempotency boundary.

### 2.2 Error codes

| Code | HTTP/tRPC mapping | Meaning |
|---|---|---|
| `PAYMENT_ROUTE_UNAVAILABLE` | `PRECONDITION_FAILED` | No enabled route matches the full buyer/seller/currency/MoR/capability tuple. |
| `FX_QUOTE_REQUIRED` | `PRECONDITION_FAILED` | Requested presentment differs from deal currency and no accepted quote is attached. |
| `FX_QUOTE_EXPIRED` | `PRECONDITION_FAILED` | The quote expired; request a new quote and renew buyer consent. |
| `ORDER_NOT_PAYABLE` | `PRECONDITION_FAILED` | Order is not in a payable state, is already paid, or its commercial terms changed. |
| `SELLER_ACCOUNT_RESTRICTED` | `PRECONDITION_FAILED` | Required connected-account capability, verification, or payout state is unavailable. |
| `IDEMPOTENCY_CONFLICT` | `CONFLICT` | The same idempotency key was used with different request content. |
| `PAYMENT_ATTEMPT_ACTIVE` | `CONFLICT` | An active attempt exists; return it rather than creating another charge. |
| `DISPUTE_NOT_ACTIONABLE` | `PRECONDITION_FAILED` | The dispute is not in a state that permits the requested action. |
| `DISPUTE_DEADLINE_PASSED` | `PRECONDITION_FAILED` | Stripe’s response deadline has passed. |
| `DISPUTE_RESPONSE_FINAL` | `CONFLICT` | An evidence response was submitted or the dispute was accepted; no second response can be sent. |
| `PROVIDER_RETRYABLE` | `SERVICE_UNAVAILABLE` | Provider operation failed transiently; retry with the same durable attempt key. |

Do not send Stripe’s raw error message or request data to the buyer. Log an internal Stripe request ID and a redacted provider error code for support.

## 3. Application procedures

The procedure names below are a proposed tRPC API surface. Inputs use Zod-equivalent validation. Responses include only DUODEAL-owned fields, not full Stripe objects. Query results are role-filtered: the buyer sees their charge and dispute status; the seller sees only fields permitted by the applicable MoR and case workflow.

### 3.1 Connect onboarding

#### `sellerPayments.startOnboarding`

Authenticated seller mutation. Creates or reuses the seller’s provider account, verifies that the seller’s country is onboardable for the selected Stripe account and account configuration, then returns a short-lived Stripe-hosted onboarding URL.

```ts
input: {
  returnPath: string;        // same-origin allowlisted relative path
  refreshPath: string;       // same-origin allowlisted relative path
  idempotencyKey: string;
}
output: {
  provider: "stripe";
  onboardingUrl: string;
  expiresAt: string;
  accountState: "pending_onboarding";
}
```

The browser cannot choose the connected-account country or mutate provider capabilities. DUODEAL derives those values from the seller’s verified business profile and allowed route policy. The account country is immutable after Stripe account creation; a seller-country change requires a new account and review, not an in-place edit.

#### `sellerPayments.getAccountStatus`

Authenticated seller query. Returns provider account state, country, and normalized capability states such as `chargesEnabled`, `payoutsEnabled`, `transfersEnabled`, and `requirementsDue`. Do not return bank-account details, identity documents, or full Stripe account data.

A seller account becomes route-eligible only after server reconciliation confirms the specific capabilities needed for the selected payment flow. `account.updated` and `capability.updated` are signals to refresh the Stripe Account object; they are not permission to mark every route active.

### 3.2 FX quote and order payment

#### `payments.createFxQuote`

Authenticated buyer mutation. Creates a quote for an existing payable obligation. The caller supplies a desired presentment currency, not a rate or amount.

```ts
input: {
  obligationId: string;
  presentmentCurrency: CurrencyCode;
  idempotencyKey: string;
}
output: {
  quote: FxQuoteView;
  dealAmount: Money;
  buyerTotal: Money;
  feeBreakdown: Array<{ kind: string; amount: Money }>;
  routeSummary: {
    provider: "stripe";
    chargeModel: "direct" | "destination" | "separate_charges_transfers";
    expiresAt: string;
  };
}
```

The server calculates the amount from the immutable order snapshot. If presentment equals deal currency, the server can return a no-FX quote with an auditable rate of 1. No foreign exchange may be inferred from the buyer’s locale or card country.

Stripe’s FX Quotes API can lock specified conversions for certain Connect flows. Availability and coverage vary by charge model and conversion stage. For example, Stripe documents separate FX behavior for direct charges, destination charges, and separate charges and transfers; a quote that locks the payment conversion does not necessarily lock later transfer or application-fee conversion. Use Stripe’s FX quote only if enabled for the connected account and exact flow. Do not promise one locked rate covers all downstream payout stages. See [Stripe’s FX Quotes API guide](https://docs.stripe.com/connect/currencies/fx-quotes-api).

#### `payments.startCheckout`

Authenticated buyer mutation. Starts a Checkout attempt for a payable obligation after verifying ownership, quote acceptance, route eligibility, and terms version.

```ts
input: {
  obligationId: string;
  acceptedFxQuoteId?: string;
  acceptedTermsHash: string;
  consentedAt: string;
  idempotencyKey: string;
}
output: {
  attemptId: string;
  provider: "stripe";
  state: "requires_customer_action" | "processing";
  checkoutUrl?: string;      // short-lived URL only; not proof of payment
  amount: Money;             // exact buyer presentment amount
  fxQuoteId?: string;
  expiresAt?: string;
}
```

Server behavior:

1. Load and lock the obligation, order, accepted commercial snapshot, and latest active attempt.
2. Confirm the caller is the buyer, the obligation is payable, the accepted terms hash matches, and the amount/currency have not changed.
3. Resolve an active route from the provider capability registry. Confirm seller account readiness and match charge model/MoR configuration.
4. If currencies differ, verify the accepted quote ID, source and target currencies, amounts, expiry, route, and quote state. Do not accept a rate supplied by the client.
5. Insert `payment_attempts` and an outbox operation before calling Stripe. Set a server-side idempotency key from the attempt ID.
6. Create a Checkout Session on the correct Stripe account context. Use a fixed, allowlisted success/cancel origin. Include a DUODEAL internal order/attempt reference in Stripe metadata; do not put unnecessary personal data in metadata.
7. Return the Checkout URL and attempt state. Do not mark the order paid here.

For Checkout, include an authenticated buyer reference and email only when available. Checkout Session line items and PaymentIntent currency and amounts must be derived from the server’s stored obligation and accepted FX quote. Stripe advises that fulfillment must be webhook-driven and idempotent; the landing page alone cannot prove a payment. See [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment).

#### `payments.getAttempt`

Authenticated buyer, seller, or authorized operations query, with a role-filtered response:

```ts
input: { attemptId: string }
output: {
  attemptId: string;
  orderId: string;
  state: "created" | "requires_customer_action" | "processing" | "succeeded" | "failed" | "cancelled" | "partially_refunded" | "refunded" | "disputed" | "reversed";
  amount: Money;
  dealAmount: Money;
  fxQuoteId?: string;
  createdAt: string;
  updatedAt: string;
}
```

The state is read from DUODEAL’s durable record, which is updated by verified events and reconciliation. A return query parameter such as `success=true` never updates it.

#### `payments.requestRefund`

Authenticated buyer request or authorized staff mutation, depending on final commercial policy. The caller cannot directly pick a Stripe account, charge ID, or arbitrary seller. The server resolves those from the payment attempt.

```ts
input: {
  orderId: string;
  amount: Money;             // must be in the original charge currency
  reason: "duplicate" | "not_received" | "not_as_described" | "other";
  idempotencyKey: string;
}
output: {
  refundRequestId: string;
  state: "requested" | "pending_provider" | "succeeded" | "failed";
  amount: Money;
}
```

A refund request is not a completed refund. Persist it and the provider refund ID, then advance state from provider events/reconciliation. Enforce remaining refundable amount and open-dispute state before creating a Stripe refund. If the actual provider refund currency/amount differs from the original buyer presentation because of FX, retain both amounts and explain the provider-confirmed result.

## 4. Dispute API

Disputes are payment cases with a provider state, accountable MoR, account scope, response deadline, and currency-specific amount. A dispute amount can differ from the original charge amount because it can be partial or affected by currency changes; persist Stripe’s actual `amount` and `currency`, not a recomputed order total. See the [Stripe Dispute object](https://docs.stripe.com/api/disputes/object).

### 4.1 Proposed dispute records

Extend the payment schema with:

| Table | Fields |
|---|---|
| `dispute_cases` | `id`, `payment_attempt_id`, `provider`, `provider_account_id`, `provider_dispute_id`, `provider_charge_id`, `payment_intent_id`, `amount_minor`, `currency`, `reason`, `provider_status`, `response_due_at`, `is_charge_refundable`, `mor_party`, `charge_model`, `balance_debit_party`, `fee_debit_party`, `assigned_team`, `created_at`, `updated_at`, `closed_at`. Unique `(provider, provider_account_id, provider_dispute_id)`. |
| `dispute_evidence_revisions` | `id`, `dispute_case_id`, `revision`, `fields_json`, `evidence_asset_refs_json`, `created_by_user_id`, `reviewed_by_user_id`, `state`, `submitted_at`, `provider_submission_count`. Keep versions immutable after submission. |
| `dispute_actions` | Append-only decisions: `id`, `dispute_case_id`, `actor_user_id`, `action`, `reason`, `idempotency_key`, `provider_request_id`, `created_at`. Unique idempotency key per case/action. |

Evidence files live in private, access-controlled storage with short-lived upload/download grants. Store storage references, checksums, MIME type, size, upload actor, and retention metadata. Do not place public links or sensitive evidence in Stripe metadata or application logs. Persist only the evidence needed for the dispute and the agreed retention period.

### 4.2 Dispute procedures

#### `disputes.listForOrder`

Authenticated buyer, seller, or authorized operations query. Returns only cases attached to the specified order that the caller is entitled to see. Include normalized status, disputed amount/currency, reason, deadline, permitted actions, and responsible party. Do not expose raw provider payloads or another seller’s payment data.

#### `disputes.getCase`

Role-scoped query by DUODEAL dispute case ID. Returns the current provider-derived state, timeline, evidence revision summaries, balance movements, response deadline, and action permissions. For a seller-as-MoR route, the seller is the accountable party; for a platform-as-MoR route, DUODEAL operations owns the decision and customer recourse. Product access does not change Stripe’s charge-type responsibility.

#### `disputes.saveEvidenceDraft`

Mutation available only to the responsible MoR party or explicitly authorized dispute staff. Accepts structured evidence fields and private storage asset references. It creates a new immutable draft revision. Validate evidence field size and file types before sending them to Stripe. The user must review fields and selected files before submission.

```ts
input: {
  disputeCaseId: string;
  expectedRevision: number;
  evidence: Record<string, string | null>;
  assetRefs: Array<{ evidenceField: string; assetId: string }>;
  idempotencyKey: string;
}
output: { revision: number; state: "draft"; allowedToSubmit: boolean }
```

#### `disputes.submitResponse`

Restricted mutation for the MoR or an authorized dispute operator. Requires a current evidence revision, an unexpired Stripe response deadline, and explicit confirmation that the final evidence packet has been reviewed. It writes the evidence through the correct Stripe account context and records the provider request ID and submission state. Stripe’s dispute response is a consequential final submission; block edits and duplicate submissions once Stripe confirms submission. Stripe’s API accepts structured text evidence and Stripe File IDs. See [responding to disputes through the API](https://docs.stripe.com/disputes/api).

```ts
input: {
  disputeCaseId: string;
  evidenceRevision: number;
  finalSubmissionConfirmed: true;
  idempotencyKey: string;
}
output: { disputeCaseId: string; state: "submitted" | "submission_pending"; submittedAt?: string }
```

#### `disputes.accept`

Restricted mutation to accept a dispute. Acceptance is treated as irreversible and closes the opportunity to submit evidence. Require a second human confirmation in the UI, record the actor and reason, verify the current Stripe state immediately before the API call, and require the provider response before setting the case to `lost`.

```ts
input: {
  disputeCaseId: string;
  expectedProviderStatus: string;
  confirmIrreversibleAction: true;
  reason: string;
  idempotencyKey: string;
}
output: { disputeCaseId: string; state: "acceptance_pending" | "lost" }
```

The buyer cannot accept or challenge a dispute on behalf of the MoR. Sellers can propose evidence when the platform is MoR, but only the designated responsible party can submit it through Stripe.

## 5. Stripe webhook endpoint

### 5.1 Endpoint and security contract

Proposed endpoint: `POST /api/stripe/connect/webhook`. This is a public webhook endpoint with no user-session requirement. It must not share the application JSON parser path before Stripe signature verification.

Processing requirements:

1. Read the exact raw request bytes with a size limit. Do not parse and reserialize the JSON before verification.
2. Select the endpoint’s signing secret from the configured environment. Verify `Stripe-Signature` with Stripe’s SDK. Reject invalid signature or malformed body with `400`; never process unverified event fields.
3. After signature verification, check `livemode` against the endpoint environment. Validate the event account context against a known platform or connected account. Do not accept arbitrary `event.account` values as a trusted route.
4. Insert a `provider_events` inbox row keyed by `(provider, provider_account_id, event.id)` and a durable work item in a database transaction. Store event ID, event type, object ID, timestamp, account context, and a SHA-256 hash. Do not store the raw webhook payload.
5. If the inbox row already exists, return `200` and do no duplicate work. If the database insert fails, return `5xx` so Stripe retries.
6. Return `2xx` promptly after the event is durably stored. Process business logic asynchronously. A valid but intentionally unhandled event is recorded and acknowledged; it must not cause an endless retry loop.

Stripe retries deliveries and does not guarantee event ordering. The worker must be idempotent, use monotonic state transitions, and retrieve the current Stripe object when event order or a stale snapshot could change the result. See [Stripe webhook requirements](https://docs.stripe.com/webhooks).

### 5.2 Event subscriptions

Subscribe only to event types required by the enabled payment methods and Connect configuration. Initial required set:

| Event | DUODEAL handling |
|---|---|
| `checkout.session.completed` | Retrieve Checkout Session; confirm `payment_status`; link it to the persisted attempt; a completed but unpaid session stays processing. |
| `checkout.session.async_payment_succeeded` | Retrieve and confirm delayed payment, then mark attempt succeeded. |
| `checkout.session.async_payment_failed` | Mark attempt failed and notify buyer; do not mark order paid. |
| `checkout.session.expired` | Expire the attempt if no payment succeeded; preserve any later authoritative payment state. |
| `payment_intent.processing` | Mark attempt processing, not paid. |
| `payment_intent.succeeded` | Confirm amount, currency, account scope, and internal attempt match, then mark paid once. |
| `payment_intent.payment_failed` | Mark failed unless the current provider object shows a later successful attempt state. |
| `payment_intent.canceled` | Mark canceled when no successful charge exists. |
| `account.updated` | Refresh connected-account requirements and capabilities; enable/disable eligible routes from the current account state. |
| `capability.updated` | Refresh the specific capability and route eligibility. |
| `charge.refunded` and `refund.updated` | Retrieve refund records, update refund movements, and preserve partial/full state. |
| `application_fee.created`, `application_fee.refunded`, `application_fee.refund.updated` | Reconcile platform fee movements and reversals. |
| `transfer.created`, `transfer.reversed`, `transfer.updated` | Reconcile seller transfer state and recovery actions. |
| `payout.paid`, `payout.failed`, `payout.canceled` | Update seller payout state; a failed payout does not reverse buyer payment. |
| `charge.dispute.created` | Create or update case, set response deadline, record dispute currency/amount, route to accountable MoR, and apply configured transfer/fulfillment hold. |
| `charge.dispute.updated` | Refresh reason, evidence details, deadline, and status. |
| `charge.dispute.closed` | Apply final provider status (`won`, `lost`, or warning closure) and schedule any approved recovery action. |
| `charge.dispute.funds_withdrawn` | Record dispute debit movement in the event’s actual currency. |
| `charge.dispute.funds_reinstated` | Record returned funds in the event’s actual currency; do not infer a win solely from an unrelated payment event. |

Stripe’s published event list is continually evolving. Validate event names and availability in the target Stripe account and API version before production subscription. See [Stripe event types](https://docs.stripe.com/api/events/types).

The current Manus-managed project integration has a fixed webhook subscription limited to `payment_intent.succeeded`, `payment_intent.payment_failed`, subscription events, and `checkout.session.completed`. It does not provide the Connect account, transfer, payout, refund, or dispute event coverage above. Therefore this specification requires a separately supported Stripe Connect event destination/subscription. Do not claim Connect dispute automation works through the existing fixed subscription alone.

### 5.3 Event account context

For each event, resolve the Stripe account context before reading or changing provider state:

- **Direct charge:** the connected account is the Stripe API account context for payment and dispute operations. Retrieve and update objects using that connected account scope.
- **Destination charge or separate charge and transfer:** the platform account is the API context for the charge and dispute. The connected-account destination is a related party, not the API owner of the charge.
- Persist both platform account ID and connected account ID when relevant. Do not select the Stripe `Stripe-Account` header from a client-supplied value.

Stripe documents that direct-charge disputes debit the connected account’s balance, while indirect-charge disputes debit the platform’s balance. The account used to respond also differs by charge type. Snapshot this responsibility on the payment attempt at creation because it is needed for refunds, dispute response, and any transfer recovery. See [Stripe Connect dispute responsibilities](https://docs.stripe.com/connect/disputes).

### 5.4 Worker transaction

For each inbox event, the worker:

1. Claims the event with a lease or row lock and records a processing attempt.
2. Resolves the DUODEAL order from a previously persisted provider-object mapping or server-controlled metadata. Never trust a metadata-only mapping without checking the database attempt.
3. Retrieves the current Stripe object in the correct account context when amount, currency, status, dispute deadline, evidence state, or transfer relationship is needed.
4. Validates environment, Stripe account, object IDs, buyer/order linkage, amount, currency, and accepted FX quote. A mismatch enters `needs_review`; it does not auto-fulfill.
5. Applies an idempotent state transition and inserts any `money_movements`/dispute action/outbox rows in the same database transaction.
6. Marks the inbox event processed only after its state updates commit. A later retry is a no-op.
7. Emits notifications and supplier actions from the outbox after commit.

Do not perform slow email, inventory, shipping, dispute evidence upload, or payout work in the webhook request. If worker processing fails after the event is acknowledged, retry from the durable inbox and alert operations after the retry limit.

## 6. Multi-currency payment state workflow

1. **Commercial agreement:** an accepted quotation or triggered GroupBuy participant creates an immutable `payment_order`/`payment_obligation` with the deal currency and terms snapshot.
2. **Quote:** buyer chooses a supported presentment currency. Backend validates the exact provider route and obtains or computes an eligible quote. It returns buyer total, fees, rate, quote expiry, and any disclosed seller payout estimate.
3. **Consent:** buyer accepts the current quote and terms hash. Save the consent and quote ID. A changed amount, route, or expired quote requires new consent.
4. **Attempt:** save attempt and outbox records, then create Checkout with idempotency. Store Checkout Session, PaymentIntent, and Connect account IDs.
5. **Pending:** `checkout.session.completed` alone is not enough for delayed methods. Keep `processing` until Stripe confirms payment success.
6. **Paid:** verified `payment_intent.succeeded` or `checkout.session.async_payment_succeeded` sets the attempt paid only after server-side cross-check. Send payment receipt and queue fulfillment under the order’s separate rules.
7. **Seller funds:** update transfer and payout states independently. A buyer-paid state does not mean the seller has received a payout.
8. **Failure:** fail or expire the attempt from provider state. Let the buyer retry only after checking that no successful or processing attempt exists.

Keep the deal, presentment, Stripe balance, connected-account settlement, seller payout, and platform-fee currencies in separate amount fields. Stripe documents different conversions at payment, transfer, payout, and fee stages. An FX quote used for one stage must not be represented as locking every later stage. See [Connect currency handling](https://docs.stripe.com/connect/currencies).

## 7. Dispute resolution workflow

### 7.1 Intake

On `charge.dispute.created`, create a case idempotently and retrieve the current dispute. Persist the Stripe dispute amount/currency, reason, status, evidence due date, `is_charge_refundable`, charge/payment-intent IDs, and account context. Link to the payment attempt through the verified provider object mapping.

Immediately notify the party responsible under the stored MoR/charge model. Create an internal deadline earlier than Stripe’s deadline to allow review. Pause future transfers or fulfillment only according to a configured order and risk policy; do not rewrite the original payment state. Do not automatically refund an already disputed charge.

Stripe’s dispute response window varies by network and can be 7–21 days. A missed deadline can forfeit the dispute. The dispute record’s `evidence_details.due_by` is the authoritative deadline field; show it in UTC and the user’s local timezone. See [Stripe’s dispute response guidance](https://docs.stripe.com/disputes/responding).

### 7.2 Evidence and decision

The responsible MoR gathers evidence tied to the accepted order: exact quote/terms version, buyer consent, payment receipt, messages, cancellation/refund policy, delivery evidence, and relevant provider records. Evidence must be accurate, relevant to the reason, and limited to material needed for the case.

DUODEAL records draft versions and review actions. A human with the required permission chooses `accept` or `challenge`; the platform must not auto-challenge solely because a seller requested it. `accept` is irreversible. For a challenge, validate the dispute is still actionable and evidence deadline has not passed, then submit once with the correct Stripe account context. Store Stripe’s submission count/state and monitor `charge.dispute.updated` and `charge.dispute.closed`.

If a dispute is an inquiry or warning, keep its warning states distinct from a formal chargeback. A later chargeback can require a new response. Stripe’s dispute object includes statuses such as `warning_needs_response`, `needs_response`, `under_review`, `won`, and `lost`; map unknown future values to `needs_review`, not a successful resolution.

### 7.3 Financial responsibility and transfer recovery

The dispute API workflow must follow the charge model that was recorded when the payment was created:

| Charge model | Dispute response/balance context | DUODEAL workflow |
|---|---|---|
| Direct charge | Connected account context; disputed amount is debited from connected-account balance, subject to the account’s negative-balance arrangement. | Route response tasks and evidence to the seller MoR or authorized party. Track the platform’s application fee separately; it is not automatically returned because a dispute occurred. |
| Destination charge | Platform context; dispute amount and fees debit the platform balance. | If the dispute is accepted/lost, assess whether to reverse the seller transfer under the signed seller terms. If challenged, wait for the outcome before reversal. |
| Separate charges and transfers | Platform context; dispute amount and fees debit the platform balance. | Keep charge and each transfer linked. Decide recovery per transfer and case. Avoid duplicate reversals from both a funds-withdrawn rule and a dispute-closed rule. |

Stripe notes that reversing a transfer while a dispute is challenged can require a later transfer back if DUODEAL wins. That return transfer can fail because of insufficient platform funds or cross-border restrictions. Track reversals and repayment as separate movements, with retry and manual-resolution states. Do not mark the seller repaid until Stripe confirms the transfer. See [Stripe Connect disputes](https://docs.stripe.com/connect/disputes).

### 7.4 Closure and reconciliation

On `charge.dispute.closed`, retrieve the current Dispute. Apply the reported final status and persist the provider balance transactions. For `won`, record any funds reinstated when confirmed; for `lost`, record the loss and any transfer-recovery action; for warning closure, do not treat it as a chargeback loss. Process `charge.dispute.funds_withdrawn` and `charge.dispute.funds_reinstated` as independent money movements. They can arrive separately from the closed event.

Run periodic reconciliation for open cases and compare internal records with Stripe’s Disputes and Balance Transaction data. Alert on unknown dispute IDs, amount/currency mismatch, missing order mapping, approaching deadlines, failed evidence submission, failed transfer reversal/repayment, and events that remain unprocessed. A Stripe Dashboard action must be reconciled back into DUODEAL before the case is treated as current.

## 8. Data protection, audit, and retention

- Store provider object identifiers, amounts, currencies, normalized statuses, event IDs, request IDs, and necessary timestamps. Do not store card numbers, CVC, API credentials, webhook secrets, Checkout client secrets, or raw webhook payloads.
- Keep evidence files private. Record access and submission actions. Apply a documented retention period and support deletion where legally required, while preserving required financial/audit records.
- Include `livemode` and provider account scope on every attempt, event, dispute, transfer, and payout record. Reject test/live cross-linking.
- Store immutable accepted order and FX snapshots. Corrections are append-only adjustment records, not edits to historical transaction terms.
- Audit staff views, evidence downloads, acceptance, challenge submission, refunds, transfer reversals, and payout retries.

## 9. Required tests before release

1. Buyer can start checkout only for their own payable obligation; changing amount, currency, seller, provider, quote ID, or connected account in the client is rejected.
2. Duplicate checkout mutation with the same idempotency key returns the same attempt. Simultaneous requests cannot create multiple charges.
3. An expired or cross-route FX quote is rejected and requires renewed buyer consent.
4. Payment success, delayed success, delayed failure, expired session, duplicate event, out-of-order event, invalid signature, wrong `livemode`, and amount/currency mismatch all produce the expected state.
5. Direct and indirect dispute events resolve to the correct Stripe account context and responsible party.
6. Partial dispute amount and currency are preserved as returned by Stripe.
7. Evidence drafts can be revised before submission; duplicate final submissions are blocked. Accepting a dispute blocks later evidence submission.
8. `won`, `lost`, warning closure, funds-withdrawn, and funds-reinstated events can arrive independently and reconcile idempotently.
9. Platform-charge dispute does not reverse a transfer before the configured outcome; a lost outcome creates at most one reversal request. A win after reversal creates a separate, retryable seller repayment movement.
10. Payout failure does not undo buyer payment. Refunded, partially refunded, disputed, and paid states remain distinct.
11. GroupBuy threshold reach creates participant obligations only under the approved trigger and never initiates charges without each participant’s separate action.
12. All of the above run with Stripe test-mode accounts and isolated staging data. No production data, live keys, live charges, or release is used.

## 10. Stripe references

- [Connect charge types](https://docs.stripe.com/connect/charges)
- [Connect merchant of record](https://docs.stripe.com/connect/merchant-of-record)
- [Connect dispute responsibilities](https://docs.stripe.com/connect/disputes)
- [Disputes API](https://docs.stripe.com/disputes/api)
- [Dispute object](https://docs.stripe.com/api/disputes/object)
- [Respond to disputes](https://docs.stripe.com/disputes/responding)
- [Webhook integration](https://docs.stripe.com/webhooks)
- [Event types](https://docs.stripe.com/api/events/types)
- [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment)
- [Connect currency handling](https://docs.stripe.com/connect/currencies)
- [Connect FX Quotes API](https://docs.stripe.com/connect/currencies/fx-quotes-api)
