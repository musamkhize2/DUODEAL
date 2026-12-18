# DUODEAL global payment routing and Stripe Connect design

**Status:** Architecture proposal; not implemented. No payment provider is enabled by this document, and it does not authorize live charges, money movement, or production release.

## Design objective

DUODEAL is a global marketplace. Its payment architecture must select a capable provider for each transaction using the transaction’s buyer country, seller country, currencies, merchant-of-record (MoR), payment method, and provider onboarding status. Stripe is the preferred provider where an eligible route exists. Other providers can cover markets or payout corridors Stripe cannot serve. The platform must fail closed when no approved route matches; it must not silently change a quoted or accepted currency.

The architecture separates five concepts that must not be collapsed into one `currency` field:

1. **Deal currency:** currency in the seller’s offer, quotation, or GroupBuy terms.
2. **Presentment currency:** currency shown to and charged to the buyer.
3. **Provider balance/settlement currency:** currency the payment provider credits to the merchant or platform balance.
4. **Seller payout currency:** currency delivered to the seller’s payout destination.
5. **Platform fee currency:** currency in which an application fee is assessed and recorded.

An order can use one currency throughout, or require an explicitly disclosed and locked conversion between these stages. Never add or compare amounts across currencies without a conversion record.

## Current baseline and boundaries

The present application has no payment router, provider SDK, checkout, payment or payout records, webhook implementation, or Connect onboarding. It stores commercial price fields as `DECIMAL(12,2)` and a three-character currency string. The UI exposes only a short set of currencies, while server validation accepts any three-letter value. This is suitable only for displaying prototype commercial terms, not for routing international payments.

Quotation acceptance and the approved GroupBuy threshold trigger remain separate from payment. Accepting a quotation records an agreement snapshot; reaching a GroupBuy target records the opt-in trigger. Neither event should create a charge by itself. Payment requires a separate order, a visible final amount/currency/FX breakdown, and an explicit buyer payment action. In particular, do not charge a GroupBuy participant merely because the group threshold was met.

## Proposed service architecture

```mermaid
flowchart LR
  Buyer[Buyer UI] --> API[Authenticated order and payment API]
  API --> Orders[Order / obligation service]
  Orders --> Router[Server-side route resolver]
  Router --> Rules[Approved route registry]
  Router --> FX[FX quote service]
  Router --> Adapter[Provider adapter interface]
  Adapter --> Stripe[Stripe Checkout / Connect]
  Adapter --> Alt[Other eligible payment providers]
  Stripe --> Hooks[Provider webhook ingress]
  Alt --> Hooks
  Hooks --> Verify[Signature verification and event inbox]
  Verify --> Worker[Idempotent payment state worker]
  Worker --> DB[(Payment records and money journal)]
  Worker --> Notify[Order / fulfillment notification]
```

The browser may request checkout for a specific order, but it never selects the provider, computes authoritative totals, supplies a trusted payout account, or marks an order paid. The server re-reads the immutable order snapshot, resolves a route, and creates the provider object. A redirect or success page is navigation only. Paid state comes from a verified provider event or a provider API reconciliation.

Use a provider adapter with operations equivalent to `checkEligibility`, `createPayment`, `verifyWebhook`, `refund`, `createSellerTransfer`, `createPayout` (where supported), and `reconcile`. Keep Stripe-specific IDs and statuses in the adapter-facing records. Normalize only the states DUODEAL needs. Provider-specific restrictions remain explicit in the route registry, not hidden in UI code.

## Money representation

Use integer minor units for all amounts sent to or received from payment APIs. Add a currency metadata table with the ISO code, standard minor-unit exponent, display conventions, and an activation state. Add provider-specific currency capability rows because a valid ISO currency is not necessarily available for every provider account, payment method, or transaction flow.

Do not use JavaScript floating-point numbers for payment amounts, FX multiplication, fee calculation, or totals. Accept decimal strings at user boundaries, validate them against the selected currency exponent and provider rules, then convert with a decimal arithmetic library to integer minor units. Return monetary values as strings or a structured `{ amountMinor: string, currency: string }` object at API boundaries. Use `BIGINT` for minor units in MySQL and ensure database/JSON handling does not coerce large values to imprecise JS `number` values.

Keep the existing two-decimal marketplace fields for historical commercial data until an additive migration is planned. Do not reinterpret existing decimals as Stripe minor units. New payable orders must take a versioned snapshot of the agreed unit price, quantity, charges, tax treatment, currency, and rounding policy, then store the resulting payment amount in minor units.

## Proposed relational schema

This is a logical schema proposal, not a ready-to-run migration. Use additive migrations and retain foreign keys to the existing buyer, seller, quotation, and GroupBuy records. Store no card PAN, CVC, client secret, API key, raw webhook body, or full bank-account number in these tables.

| Table | Core fields and purpose |
|---|---|
| `currencies` | `code CHAR(3) PK`, `minor_unit TINYINT`, `display_locale_rule`, `active`, `metadata_version`. ISO/default formatting data only; not a claim that all providers support the currency. |
| `provider_capabilities` | `provider`, `provider_account_id`, `environment`, `buyer_country`, `seller_country`, `payment_currency`, `settlement_currency`, `payout_currency`, `payment_method`, `charge_model`, `mor_party`, `capability_status`, `valid_from`, `valid_until`, `source_checked_at`, `policy_version`. Unique exact route tuple. Disable stale or unverified tuples. |
| `merchant_entities` | DUODEAL-controlled legal entities: `id`, `legal_name`, `incorporation_country`, `operating_countries`, `status`, `created_at`. Do not assume one platform entity can serve all jurisdictions. |
| `provider_accounts` | `id`, `merchant_entity_id`, `provider`, `environment`, `provider_account_id`, `account_country`, `onboarding_state`, `charges_enabled`, `payouts_enabled`, `capabilities_json`, timestamps. Secrets remain in the protected configuration store. |
| `seller_provider_accounts` | `id`, `seller_user_id`, `provider`, `provider_account_id` or recipient ID, `account_country`, `onboarding_state`, capability flags, `last_verified_at`. One seller may have accounts with multiple providers. Do not store bank credentials. |
| `payment_orders` | One commercial order linked to an accepted quotation or GroupBuy participant: `id`, `order_type`, source IDs, `buyer_user_id`, `seller_user_id`, `merchant_entity_id`, `deal_currency`, `terms_snapshot_json`, `terms_hash`, state, timestamps. Enforce one order per accepted source/version where appropriate. |
| `payment_obligations` | Buyer-facing payable amount: `id`, `order_id`, `amount_minor BIGINT`, `currency CHAR(3)`, `description`, `due_at`, `consent_version`, `consented_at`, `status`. Create separate obligations for each GroupBuy participant rather than collecting a pooled balance by default. |
| `fx_quotes` | Immutable conversion snapshot: `id`, `payment_obligation_id`, `provider`, `from_currency`, `to_currency`, `source_amount_minor`, `target_amount_minor`, `rate DECIMAL(24,12)`, `rate_source`, `fee_minor`, `fee_currency`, `rounding_rule`, `quoted_at`, `expires_at`, `accepted_at`, `provider_quote_id`. Capture a new quote when the old one expires. |
| `payment_attempts` | Each attempt: `id`, `payment_obligation_id`, `provider`, `provider_account_id`, `route_version`, `attempt_number`, `amount_minor`, `currency`, `provider_payment_id`, `checkout_session_id`, `idempotency_key`, `status`, timestamps. Unique `(provider, provider_account_id, idempotency_key)`. Never treat a Checkout URL or client return as proof of payment. |
| `provider_events` | Webhook inbox/deduplication: `id`, `provider`, `provider_account_id`, `provider_event_id`, `event_type`, `object_id`, `payload_sha256`, `received_at`, `processed_at`, `processing_state`, `last_error_code`. Unique `(provider, provider_account_id, provider_event_id)`. Store no raw body. |
| `money_movements` | Provider-confirmed charge, fee, refund, transfer, payout, dispute, or reversal: `id`, `order_id`, `payment_attempt_id`, `provider`, `provider_object_id`, `movement_type`, `amount_minor`, `currency`, `state`, `effective_at`, `source_event_id`. Unique provider object/movement identity. |
| `payment_route_audit` | Append-only route decision: transaction ID, route registry version, input dimensions, selected provider/account/charge model, reason codes, `decision_at`. Avoid sensitive payment data. Needed to explain why a provider was selected or rejected. |
| `payment_outbox` | Durable work queue for provider operations and post-payment notifications: `id`, `aggregate_type`, `aggregate_id`, `operation`, `idempotency_key`, `payload_reference`, state, attempts, next retry, timestamps. Unique operation key. |

For stronger accounting controls, add a balanced, append-only journal when the commercial model and fee ownership are settled. Each journal transaction must balance within each currency. FX conversions must be represented as linked source-currency and target-currency entries with the accepted `fx_quotes` record; never balance unlike currencies by arithmetic alone. Do not use a provider’s current balance as DUODEAL’s order ledger.

## Route resolution

The backend route resolver accepts a canonical request containing the buyer country, seller country, buyer-selected presentment currency, deal currency, required payout currency, payment method, order type, platform legal entity, intended MoR, seller provider-account status, amount, and timestamp.

It selects only a route whose provider account is active and whose exact tuple is enabled and recently checked. The route must support the requested payment currency and payment method, the seller’s country and payout method, the selected charge model, and required verification capabilities. Apply amount limits and currency exponents from the provider capability record. A route must also meet the saved MoR policy for that order.

Resolve ambiguity by rejecting overlapping live rules at registry-write time. Do not rely on a “first match” over broad country wildcards. If no route matches, return a clear unavailable result and offer only an explicit alternative route or currency. Record the decision and policy version. Never change currency or provider after the buyer accepts the amount without obtaining renewed consent.

Provider capability data changes. Refresh it from provider onboarding/capability events and scheduled reconciliation, and require an operator-approved route state for production use. A database row alone does not prove that a provider account is allowed to process a real transaction.

## Stripe Connect design

Before selecting a Stripe charge type, DUODEAL must determine the MoR for the specific buyer-seller transaction. Stripe’s guidance says the MoR is determined by the customer-facing arrangement, support/refund responsibility, descriptor, and seller/platform role—not by the API charge type. The site, checkout, receipt, statement descriptor, terms, dispute operations, and Connect configuration must identify the same responsible party. See [Stripe’s MoR guide](https://docs.stripe.com/connect/merchant-of-record).

Use the following mapping as an architecture decision, subject to Stripe approval and legal review:

| Actual MoR | Candidate Connect flow | Design constraint |
|---|---|---|
| DUODEAL platform | Destination charge without `on_behalf_of`, or separate charges and transfers without `on_behalf_of` | Platform assumes customer-facing transaction responsibility. Keep seller transfer states separate from buyer payment success. |
| Seller/connected account | Direct charge, or destination/separate-charge flow with `on_behalf_of` where eligible | Seller must be presented as the merchant. Verify seller-country onboarding, charge, liability, and payout support for the exact configuration. |

Use hosted Checkout for buyer authentication/confirmation and create payment objects server-side. Apply Stripe idempotency keys derived from a durable DUODEAL payment attempt. Store account-scoped Stripe object IDs and amount/currency snapshots. Never put secret keys in client code.

Connect onboarding state is not a one-time checkbox. Require the seller account’s relevant capabilities and payouts to be active before making a route eligible. Keep separate booleans or status fields for charges, transfers, payouts, and required verification. Reconcile account/capability changes and disable routes when requirements become due or a capability is lost.

Stripe states that Connect cross-border transfers/payouts are supported between platforms and connected accounts in the US, UK, EEA, Canada, and Switzerland. Its documentation directs platforms to Global Payouts where available, merchant-of-record connected accounts for certain other-country cases, or Stripe sales for alternatives. Global Payouts is separately available to US and UK businesses, requires Treasury, and is intended for businesses that already hold required money-movement licences. These are distinct route types, not interchangeable switches. See [Connect cross-border payouts](https://docs.stripe.com/connect/connect-cross-border-payouts), [Global Payouts availability](https://docs.stripe.com/global-payouts), and [recipient requirements](https://docs.stripe.com/global-payouts/recipient-requirements).

The existing Manus-managed Stripe integration is provisioning only; it does not supply DUODEAL’s payment database or fulfillment code. Its registered webhook subscription is fixed to six event types and does not include Connect account/capability, transfer, payout, or dispute lifecycle events. A production Connect design must provide and verify the complete webhook event coverage it needs, either through an owner-configured Stripe Connect webhook endpoint or another supported Stripe account integration. Do not assume the current fixed subscription is sufficient. See the [platform Stripe integration contract](https://docs.stripe.com/webhooks) and the project’s Webdev payment integration guidance.

Stripe supports many presentment currencies, but presentment, settlement, and seller transfer currencies remain separate. Conversion may occur at the payment or transfer stage and can incur fees. Use the provider’s current currency and account eligibility rules; do not infer payout support from charge support. See [Stripe currencies](https://docs.stripe.com/currencies), [Connect currency handling](https://docs.stripe.com/connect/currencies), and [additional-currency settlement](https://docs.stripe.com/payments/currencies/settlement-payouts).

## Transaction flows

### Accepted quotation

1. Buyer accepts a specific quotation version. Persist the acceptance snapshot as today; do not mark the commercial order paid or fulfilled.
2. Create a `payment_order` from the accepted quotation snapshot and create a payable obligation only after the final delivery, tax, and charge amounts are known.
3. Compute totals with decimal-safe arithmetic. Resolve a route and, if required, obtain an FX quote. Display deal amount, buyer charge amount, currency conversion, provider/platform fees, and quote expiry.
4. Buyer explicitly confirms the payment amount and starts Checkout. Persist a new attempt and outbox operation before calling the provider; use stable idempotency keys on retries.
5. Verify the webhook signature against the exact raw bytes. Deduplicate the provider event, update payment state transactionally, and schedule later order notifications or fulfillment work.

### GroupBuy

1. Keep the existing opt-in threshold commitment and terms snapshot authoritative. Do not create payment attempts while the threshold is unqualified.
2. When the qualifying target is reached under the existing transactional rules, record the trigger and notify each eligible participant. Generate participant-specific obligations from that participant’s accepted quantity and exact accepted terms.
3. Ask each participant to review the final amount, currency, delivery/tax terms, FX quote if any, and payment deadline. Require a distinct payment action. No automatic charge follows from threshold reach alone.
4. Do not interpret one participant’s payment as proof that other participants paid or that the whole GroupBuy fulfilled. Track participant obligations independently and gate supplier-level fulfillment on the disclosed operational rule.

### Refunds, failures, and disputes

Model partial refunds, full refunds, reversals, disputes, and payout failures as separate provider-confirmed movements. Use the original payment currency and provider object as the reference. If a refund must convert currency, preserve the actual provider debit/credit amounts and explain any difference from the buyer’s original display amount. Do not overwrite a paid state with a later refund; retain the full event history.

## State and reliability rules

- Payment states: `created`, `requires_customer_action`, `processing`, `succeeded`, `failed`, `cancelled`, `partially_refunded`, `refunded`, `disputed`, and `reversed`. Keep order/fulfillment state separate.
- The success redirect never advances an order to paid. Only a verified webhook or server-to-provider reconciliation can do so.
- Verify signatures against unparsed request bytes. Persist the provider event ID before acknowledging accepted work. Duplicate event delivery must be a no-op.
- Use a durable outbox for provider calls and notifications. A database transaction cannot atomically commit with Stripe; the outbox and idempotency key make retries safe.
- Use uniqueness constraints on provider event IDs, provider payment IDs, transfer IDs, payout IDs, and business idempotency keys. Keep retryable and terminal error states distinct.
- Run reconciliation against provider API/report data. Flag mismatched amount, currency, order, seller, route, and status for review rather than correcting silently.
- Never hold customer money in DUODEAL’s ordinary operating balance as a substitute for a supported marketplace settlement model. Do not label a flow escrow unless legally and operationally supported.

## Security, privacy, and operations

Keep provider secret keys in the protected environment/connector store. Use separate test and live accounts/configuration. Do not load live keys into test deployments or production records into test environments. Restrict payment operations to the authenticated buyer who owns the obligation and to authorized server-side workers. Verify that no client can change the amount, currency, recipient, provider, or connected-account ID after order creation.

Log immutable route decisions and provider object IDs, but omit card data, bank credentials, raw webhook bodies, and secrets. Rate-limit checkout creation and require idempotency keys. Monitor webhook lag, failed retries, pending obligations, payout failures, refund/dispute queues, and route-capability expiry.

## Rollout plan

1. Confirm transaction-level MoR, who bears refunds/disputes, commission rules, tax/delivery responsibility, and the seller settlement model with legal and finance reviewers.
2. Confirm eligible provider account entities and each intended country/currency/payment/payout corridor directly with the providers. Add approved exact route rows only after account capability checks.
3. Introduce currency metadata and payment tables using additive staging migrations. Keep the present prototype fields unchanged until a controlled data migration is specified.
4. Implement a mock provider adapter and route resolver first. Test unsupported, stale, ambiguous, and currency-mismatch routes fail closed.
5. Implement Stripe test-mode Checkout and Connect onboarding for one approved route. Add raw-body webhooks, deduplication, outbox handling, reconciliation, refund and dispute recording, then end-to-end staging tests.
6. Add alternate providers behind the same adapter contract, with separate route capabilities, webhook signatures, event deduplication, and provider-specific payout checks.
7. Keep production payment activation and release as separate, explicit authorization gates. Do not automatically publish or switch to live credentials when tests pass.

## Acceptance criteria

- The same order cannot be charged twice through concurrent or retried requests.
- Totals and conversion amounts are correct for zero-, two-, and three-decimal currencies and provider-specific rounding rules.
- A mixed-currency order cannot be paid without an explicit accepted FX snapshot and displayed total.
- The route resolver rejects a provider route when any buyer/seller country, currency, method, MoR, account capability, or amount constraint fails.
- GroupBuy threshold reach creates participant obligations only after the approved trigger and never charges participants automatically.
- Checkout returns do not mark payment successful; signed, deduplicated events do.
- Charge, fee, transfer, payout, refund, dispute, and reversal records reconcile to provider data without summing unlike currencies.
- A failed or unavailable provider route produces no checkout session and does not alter the agreed order currency or amount.

## References

- [Stripe supported currencies](https://docs.stripe.com/currencies)
- [Stripe Connect: Work with multiple currencies](https://docs.stripe.com/connect/currencies)
- [Stripe Connect: Determine and configure the merchant of record](https://docs.stripe.com/connect/merchant-of-record)
- [Stripe Connect cross-border payouts](https://docs.stripe.com/connect/connect-cross-border-payouts)
- [Stripe Global Payouts availability](https://docs.stripe.com/global-payouts)
- [Stripe Global Payouts recipient requirements](https://docs.stripe.com/global-payouts/recipient-requirements)
- [Stripe settlement in additional currencies](https://docs.stripe.com/payments/currencies/settlement-payouts)
- DUODEAL baseline: `drizzle/schema.ts`, `server/dealRouter.ts`, `README.md`, and `RELEASE_READINESS.md`.
