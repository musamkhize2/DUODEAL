# DUODEAL — implementation plan

## Product scope and approach

Deliver a polished, responsive, database-backed web MVP demonstrating DUODEAL’s commercial dealmaking loop for multiple real users. Use Manus OAuth for account identity and the managed MySQL database for shared marketplace records. Support buyer/seller personas, merchant profiles, marketplace offers, purchase requests, GroupBuy participation, seller quotations, negotiation history, user-specific My Deals, and explicit acceptance/rejection of proposals. Support global-ready location and currency fields while presenting South African Rand and KwaZulu-Natal as the pilot context. Include a real AI-assisted commercial proposal suggestion only when credentials are available; suggestions never send automatically, create offers, alter authority limits, or accept deals. Keep payments, merchant verification approval, fulfilment integrations, country-specific legal compliance, and transaction settlement out of the live scope.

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
