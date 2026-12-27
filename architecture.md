# Deal-Collective architecture and visual direction

## Existing application architecture

The application remains the existing React 19, TypeScript, Vite, Express, tRPC, Drizzle ORM, and MySQL web application. Shared marketplace views live in `client/src/pages/Home.tsx`; global visual tokens and responsive layout live in `client/src/index.css`; the route manifest and browser metadata remain in `client/public/manus-routes.json` and `client/index.html`. Production-readiness work adds recipient-scoped in-app notifications: GroupBuy threshold notifications are inserted in the same transaction as the state transition, exposed only to their recipient through tRPC, and shown in the authenticated workspace bell/inbox. The inbox is in-app only; no email, SMS, push, or offline-delivery provider is configured. Country and currency remain properties of individual deals.

## Design

- **Design Movement:** Contemporary global commerce, with restrained editorial polish and clear product-workspace utility.
- **Core Principles:** Legible at a glance; trustworthy rather than flashy; local deal terms within a global network; consistent accessible contrast.
- **Color Philosophy:** Deep maritime navy signals dependable cross-border coordination. Warm globe-gold draws attention to shared value and key actions; cool porcelain surfaces keep dense deal information calm.
- **Layout Paradigm:** Retain the existing persistent workspace navigation and fluid working canvas, with clear panels and responsive mobile navigation.
- **Signature Elements:** A clean globe-and-orbit mark; fine gold highlights; quiet orbital geometry echoed in the hero.
- **Interaction Philosophy:** Clear hierarchy, visible active states, and restrained motion; no decorative styling should obscure terms or disclosures.
- **Animation:** Preserve existing short, subtle transitions and honor reduced-motion preferences.
- **Typography System:** Existing Manrope for interface text paired with Newsreader for editorial emphasis.
- **Brand Essence:** A global marketplace helping buyers and suppliers make shared value from clearer deal terms; confident, collaborative, practical.
- **Brand Voice:** Direct, globally minded, and candid about prototype boundaries. Example: “Good buying starts with clear terms.” “One network. Deal terms that travel with the opportunity.”
- **Wordmark & Logo:** Deal-Collective wordmark paired with the supplied globe-and-gold-orbit symbol, isolated on transparency.
- **Signature Brand Color:** Globe gold `#E1B44F`, anchored by deep navy `#102B50`.
