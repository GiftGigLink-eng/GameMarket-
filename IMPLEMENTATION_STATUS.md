# Implementation status

## Executed and verified with the real toolchain
| Check | Result |
|---|---|
| `npm run typecheck` (`tsc --noEmit`) | Passed (exit 0, 0 errors against real React/Firebase/Lucide typings) |
| `npm run lint` (`tsc --noEmit`) | Passed (exit 0) |
| `npm test` (`vitest run` — marketplace 51, international 22, rules-drift 9, routes 7, migration 3) | 92 passed, 0 failed (5 files) |
| `npm run test:rules` (Firebase CLI 15.37.0 Firestore Emulator + OpenJDK 21.0.13.1, `--project demo-gamemarket`) | 86 passed, 0 failed (`tests/rules/firestore.rules.test.ts`) |
| `npm run build` (`tsc --noEmit && vite build`) | Passed (Vite + Tailwind CSS bundle built cleanly in `dist/`) |
| Firestore rules & index audit (`firestore.rules`, `firestore.indexes.json`) | Audited against all 12 collections (including `restriction_statuses`) and all 17 composite index queries; all queries bounded with `limit(<=50)` |

## Completed repairs (including migration & restriction-status privacy hardening)
- **Restriction Backfill Migration (`scripts/backfill-restriction-statuses.mjs`)**:
  - Added an idempotent Firebase Admin SDK migration script bound strictly to `gamemarket-72f54` (`verifyTargetProject`), defaulting to dry run (`--dry-run`) and requiring explicit `--apply` to commit bounded `WriteBatch` operations.
  - Paginates across all `restrictions/{uid}` documents via `FieldPath.documentId()` + `db.getAll`, writes only `{ restricted: true, updatedAt: FieldValue.serverTimestamp() }` (never copying moderation reasons, admin UIDs, or private fields), reports counts (`existingRestrictions`, `correctStatuses`, `missingStatuses`, `repairStatuses`, `migratedStatuses`, `failures`), and separately flags orphan `restriction_statuses/{uid}` docs without deleting them automatically.
- **Restriction-Status Privacy Hardening (`firestore.rules` + `marketplaceService.ts`)**:
  - Hardened `restriction_statuses/{uid}` read access from public to authenticated single-document reads only (`allow get: if signedIn(); allow list: if false;`), keeping strict schema `['restricted', 'updatedAt']` and admin-only atomic binding (`existsAfter`/`!existsAfter`) with `restrictions/{uid}`.
  - Updated `isAccountRestrictedStatus(uid)` in `src/lib/marketplaceService.ts` to short-circuit cleanly when `auth.currentUser` is absent, and verified unauthenticated denial, authenticated lookup, buyer cancellation of `accepted`/`in_progress`/`delivered` orders on restricted providers, `delivered -> completed` confirmation, and seller blocks in the Firestore Emulator.
- **3A + Buyer Cancellation UI Fix (`restriction_statuses/{uid}` + `Orders.tsx` + `marketplaceService.ts` + `marketplaceValidation.ts` + `adminService.ts`)**:
  - Updated `applyModeration` (`restrict_account` / `lift_restriction`) and `liftAccountRestriction` in `adminService.ts` to keep `restriction_statuses/{uid}` atomically synced with `restrictions/{uid}` in one `writeBatch`.
  - Added `isAccountRestrictedStatus(uid)` and transactional `restriction_statuses` lookup inside `updateOrderStatus` (`marketplaceService.ts`), updated `availableOrderActions` / `canTransitionOrder` (`marketplaceValidation.ts`) with `{ sellerRestricted }`, and updated `OrderDetailScreen` (`Orders.tsx`) so buyers see **Cancel order** (plus clear restriction explanation) on `accepted`, `in_progress`, and `delivered` orders involving a restricted provider while preserving **Confirm completed work** on `delivered` orders and keeping restricted providers blocked.
- **3B — International currency support**: 154 ISO 4217 currencies (`CURRENCY_CODES` and `firestore.rules` `validCurrency`) and 242 mapped territories with explicit fallback metadata (`PS` explicitly signals `isFallback: true`).
- **3C — Portfolios & imagery**: Allowlisted HTTPS `portfolioLinks` (max 4, no `@` userinfo) validated identically in `firestore.rules` and `marketplaceValidation.ts`; uploaded binary images deferred for Spark compliance.
- **3D — Duplicate conversations**: Server-enforced canonical UID ordering (`participantIds[0] < participantIds[1]`), active/paused service checks, deterministic doc ID, and client request coalescing.
- **3E — Order deadline reliability**: HTTP `Date` clock-skew estimation (`estimateServerNow`), `(now + 60s, now + 90d - 5m]` buffer, and standard-delivery default option.
- **3F — Provider onboarding consistency**: Prevented clearing `country`/`providerType` on `public_profiles` in both `firestore.rules` and `validateProfileUpdate`.

## NOT VERIFIED
- Live execution of `scripts/backfill-restriction-statuses.mjs` against production `gamemarket-72f54` (no live service-account key in workspace and live project mutations intentionally withheld until deployment)
- Live authenticated end-to-end flows (listing creation/editing, orders, messaging, reviews, reports, moderation) against deployed `gamemarket-72f54` rules and indexes
- Index build status on live `gamemarket-72f54` (rules and indexes intentionally not deployed yet)
- `package-lock.json` generation (`bun.lock` is present; run `npm install` if locking for `npm ci`)

## Not done by design
No Firebase deploy (rules or indexes), no Blaze upgrade, no Storage, no Cloud Functions/Run, no payments/wallets/escrow, no Gaming Hub access, no GitHub push.
