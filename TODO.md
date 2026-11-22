# DUODEAL implementation outcomes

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
- Show volume-price thresholds and a commitment deadline; distinguish expressions of interest from binding purchase commitments.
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
