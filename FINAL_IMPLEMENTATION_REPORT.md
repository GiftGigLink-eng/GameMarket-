# Final implementation report — Pre-Deployment Verification

Scope delivered: final pre-deployment repair, restriction-status privacy hardening, and backfill migration tooling (`scripts/backfill-restriction-statuses.mjs`, `firestore.rules`, `src/lib/marketplaceValidation.ts`, `src/lib/marketplaceService.ts`, `src/lib/adminService.ts`, `src/screens/Orders.tsx`, `docs/ARCHITECTURE.md`), expanded unit/drift/migration tests and Firestore Emulator security rules tests, full build verification, and Spark cost/index audit.

## Verified checks
- `npm run typecheck` (`tsc --noEmit`): 0 errors (exit 0)
- `npm run lint` (`tsc --noEmit`): 0 errors (exit 0)
- `npm test`: 92/92 unit, drift & migration tests passed (`tests/international.test.ts` 22, `tests/marketplace.test.ts` 51, `tests/rulesDrift.test.ts` 9, `tests/routes.test.ts` 7, `tests/migration.test.ts` 3)
- `npm run test:rules` (Firebase CLI 15.37.0 Firestore Emulator + OpenJDK 21.0.13.1): 86/86 security rules tests passed
- `npm run build` (`tsc --noEmit && vite build`): passed (production bundle built cleanly in `dist/`)

## Migration & restriction-status privacy hardening
- Added `scripts/backfill-restriction-statuses.mjs`: an idempotent Admin SDK migration script locked to `gamemarket-72f54` that defaults to dry run (`--dry-run`), requires `--apply` to write, paginates all `restrictions/{uid}` docs, writes only `{ restricted: true, updatedAt: FieldValue.serverTimestamp() }` to `restriction_statuses/{uid}`, reports counts and failures, and flags orphan status docs separately without deleting them automatically.
- Tightened `restriction_statuses/{uid}` in `firestore.rules` from public reads to authenticated single-document reads only (`allow get: if signedIn(); allow list: if false;`), keeping strict schema `['restricted', 'updatedAt']` and admin-only writes bound via `existsAfter` / `!existsAfter` to `restrictions/{uid}`.
- Updated `isAccountRestrictedStatus(uid)` (`marketplaceService.ts`) to short-circuit when signed out, while keeping `availableOrderActions` / `canTransitionOrder` (`marketplaceValidation.ts`) and `OrderDetailScreen` (`Orders.tsx`) showing **Cancel order** on `accepted`, `in_progress`, and `delivered` orders involving a restricted provider and keeping **Confirm completed work** active on `delivered` orders.

## Remaining deployment steps
- **OPEN (Deployment & pre-launch backfill)** — `firestore.rules` and `firestore.indexes.json` are verified in the emulator and ready for manual deployment to `gamemarket-72f54` (`africa-south1`, Spark plan). Run `scripts/backfill-restriction-statuses.mjs` (dry-run then `--apply` with a local `GOOGLE_APPLICATION_CREDENTIALS` service-account file) before opening traffic if any `restrictions/{uid}` documents already exist.

Not modified: live Firebase (`gamemarket-72f54`), Spark billing plan, Gaming Hub project, GitHub remote.
