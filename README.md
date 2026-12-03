# GameMarket

A global marketplace where gamers hire coaches, designers, video editors, event organisers and community managers. GameMarket is independent: **not** Gaming Hub, a launcher, an emulator, a wallet or a betting product.

> **Payments, wallets, escrow and payouts are deferred.** A price is informational; an **order is a workflow record, not proof of payment**. The UI says so wherever it matters.

> **Pre-deployment verified — rules & indexes not yet published to production.** Typecheck, Vitest (92 unit/drift/migration tests), Vite build, and Firestore emulator rules tests (86 tests) all pass locally. See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). Complete the manual Firebase deployment steps below before opening live traffic.

## What's in this release
- Dark/purple mobile-first UI with a 5-item bottom nav (Home, Marketplace, Orders, Messages, Account) and a desktop top nav.
- Welcome/Auth, Home, Marketplace (category/country/sort/search), Service details, Provider profile (with allowlisted HTTPS portfolio links), Orders (tabs, progress tracker, deadline skew guard, restricted-provider buyer cancellation via auth-only `restriction_statuses` & admin resolution), Messages (unread dots + canonical deduplicated conversation threads), Account, Seller Studio (onboarding with field preservation, listings, orders, verification request), Settings (country, language, locale, time zone), Help, About, Admin (reports, verification, restricted accounts & open-order resolution, audit log).
- Global: 243 ISO 3166-1 territories, 154 ISO 4217 currencies (242 mapped official currencies + explicit unmapped fallback, **no conversion**), locale-aware dates/numbers, deadlines shown in each viewer's time zone using HTTP `Date` skew estimation + `(now + 60s, now + 90d - 5m]` buffer, English catalogue with fallback in `src/lib/i18n.ts`.
- Trust & moderation: verified badge only when an admin-written `provider_verifications/{uid}` record exists; individual vs business providers; provider onboarding (country, type, policy acceptance) required before publishing and preserved on profile edits; reports; append-only moderation log; account restrictions (`restrictions/{uid}` paired atomically with minimal authenticated-readable `restriction_statuses/{uid}` so signed-in buyers can confirm delivered work or cancel eligible orders on restricted providers without exposing moderation reasons/admin UIDs, and admins can resolve open orders with an audit note); admin only through a custom claim; ratings are real aggregates changed only together with a real review.
- Spark-native portfolio & imagery: providers can attach up to 4 allowlisted HTTPS portfolio links (`youtube.com`, `youtu.be`, `twitch.tv`, `behance.net`, `artstation.com`, `dribbble.com`, `github.com`, `figma.com`, `vimeo.com`); service listings use deterministic category artwork. Binary image uploads remain intentionally deferred (Storage requires Blaze).

## Stack
React 19, TypeScript, Vite, Tailwind 4, Firebase Auth + Firestore (client SDK), Vitest. Spark plan only: no Functions, Run or Storage.

## Setup
```bash
npm install     # creates package-lock.json (none shipped; commit it), then use npm ci
npm run dev
```
Firebase config for `gamemarket-72f54` is in `firebase-applet-config.json`; the app refuses to start against the Gaming Hub project. Never commit service-account keys.

### Firebase steps (manual — nothing is deployed for you)
If the marketplace shows a permission error while signed out, the **rules have not been published** to `gamemarket-72f54`.
1. Authentication → enable **Email/Password**.
2. Firestore Console → Rules → paste `firestore.rules` → Publish. (Or `npx firebase-tools deploy --only firestore:rules,firestore:indexes --project gamemarket-72f54`.)
3. Firestore → Indexes → create those in `firestore.indexes.json` (or deploy them). Queries fail with "requires an index" until built.
4. First admin (only trusted path): `node scripts/set-admin-claim.mjs you@example.com` with a local service-account key (`GOOGLE_APPLICATION_CREDENTIALS`), then sign out/in.
5. Pre-launch restriction status backfill (for any existing `restrictions/{uid}` records): on a trusted operator machine with a locally stored `gamemarket-72f54` service-account key (never commit it):
   ```bash
   npm install --no-save firebase-admin
   export GOOGLE_APPLICATION_CREDENTIALS=/secure/path/gamemarket-72f54-service-account.json
   node scripts/backfill-restriction-statuses.mjs           # dry run first (default; zero writes)
   node scripts/backfill-restriction-statuses.mjs --apply   # creates/repairs missing statuses; reports orphans separately
   ```

## Verify (on your machine)
`npm ci` → `npm run typecheck` → `npm test` → `npm run test:rules` (needs Java 21+) → `npm run build`.

## Layout
`src/app` (context, routing) · `src/screens` · `src/components` · `src/lib` (validation, services, i18n, international, routes) · `firestore.rules` · `firestore.indexes.json` · `tests/` · `scripts/` (`set-admin-claim.mjs`, `backfill-restriction-statuses.mjs`) · `docs/ARCHITECTURE.md`.

## Known limitations
- Client-side text search filters only the currently loaded page/batch of services (full-text search is omitted on Spark without third-party indexing).
- Binary image uploads for listings/avatars remain deferred because Firebase Storage requires Blaze and base64 blobs are excluded from Firestore; allowlisted HTTPS portfolio links cover provider showcase needs on Spark.
- Order `dueAt` uses a client-proposed custom timestamp synchronized with same-origin HTTP `Date` headers rather than a server-computed arbitrary future date (Firestore Security Rules cannot compute client-chosen custom `duration` additions without `request.time` arithmetic from fixed offsets, though stage timestamps `acceptedAt`/`startedAt`/`deliveredAt`/`completedAt`/`declinedAt`/`cancelledAt` remain strict `request.time` server timestamps).
- Admins cannot read private conversation messages (participant-only by design).
