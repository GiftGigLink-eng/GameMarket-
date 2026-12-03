# GameMarket architecture

## Principles
- Security lives in `firestore.rules`; the client only gives early feedback (`marketplaceValidation.ts` mirrors the rules).
- Spark-plan only: no Functions/Run/Storage. Every list query is bounded; the only realtime listener is the open conversation (50 newest messages) and is cleaned up on close.
- Screens load their own data lazily and re-fetch only when missing or older than 60 s, or after a mutation.

## Collections

| Path | Purpose | Key fields |
|---|---|---|
| `public_profiles/{uid}` | public profile (no email/role) | displayName, bio, skills[≤8], location, createdAt, updatedAt |
| `services/{id}` | listings | sellerId, sellerName, title, description, category, game, pricingType, priceAmount, currency (ISO 4217, never converted), sellerCountry, highlights[≤5], ratingCount/Sum/Avg, deliveryDays, tags[≤8], status (`active`/`paused`/`removed`), moderationNote?, createdAt, updatedAt |
| `orders/{id}` | order workflow records | serviceId, serviceTitle, pricingType, priceAmount, currency, deliveryDays (snapshot), dueAt?, stage timestamps, buyerId/Name, sellerId/Name, brief, status, deliveryNote?, createdAt, updatedAt |
| `conversations/{uid}_{uid}_{serviceId}` | private thread | participantIds[2], participantNames, contextServiceId, lastMessage, createdAt, updatedAt |
| `conversations/{id}/messages/{id}` | messages | senderId, text, createdAt |
| `reviews/{orderId}` | one review per order | orderId, serviceId, sellerId, buyerId, buyerName, rating 1–5, comment, createdAt |
| `reports/{reporter}_{type}_{target}` | one report per user per target | reporterId, targetType (`service`/`user`), targetId, reason, details, status, resolution?, reviewedBy?, createdAt, updatedAt? |
| `restrictions/{uid}` | admin-written private account restriction | reason, restrictedBy, createdAt |
| `restriction_statuses/{uid}` | minimal authenticated-readable restriction indicator (atomically synced) | restricted (`true`), updatedAt |

Categories: `coaching`, `graphics_design`, `video_editing`, `tournaments_events`, `community`, `other`.

## Order lifecycle (status names: `requested`, not `pending`)

| From | Provider may | Buyer may |
|---|---|---|
| requested | accepted · declined · cancelled | cancelled |
| accepted | in_progress · cancelled | – |
| in_progress | delivered (needs delivery note) · cancelled | – |
| delivered | – | completed |
| declined / completed / cancelled | terminal | terminal |

Enforced twice: `canTransitionOrder` (client, inside a Firestore transaction that re-reads the order) and `firestore.rules`. Only `status`, `updatedAt` (and `deliveryNote` on delivery) can change; identity, brief, price label and listing reference are immutable. Dispute resolution is not implemented.

## Security rules summary
- **Admin**: `request.auth.token.admin == true` (custom claim set by `scripts/set-admin-claim.mjs`). No Firestore field grants admin.
- **Restricted accounts** (`restrictions/{uid}` + synced `restriction_statuses/{uid}`): cannot create/edit services, orders, profiles, messages, reviews or reports; a restricted provider's listings cannot receive new orders. Authenticated users (including buyers on orders) can read `restriction_statuses/{uid}` by document ID (`allow get: if signedIn(); allow list: if false;`) without seeing private moderation reasons or admin UIDs to cancel eligible existing orders (`accepted`, `in_progress`, `delivered`) or still confirm delivered work; unauthenticated reads are denied. Existing `restrictions/{uid}` records are backfilled pre-launch via `scripts/backfill-restriction-statuses.mjs`.
- **Timestamps** must equal `request.time`.
- **Services**: public read of `active`; owner/admin read others; owner edits content/status within `active|paused`; admin may set `removed`/`paused` only; no deletes.
- **Orders**: created only by the buyer for an `active` listing with matching seller, title, price label and names; read by the two parties only.
- **Conversations**: only the buyer side can start one (ID must equal `uidA_uidB_serviceId`, service seller must be a participant); participants read/write; messages immutable.
- **Reviews**: ID = order ID; buyer of a `completed` order only; immutable → duplicates impossible.
- **Reports**: any active member may create (target must exist, one per target); only admins read/decide.
- **Public lists** (services, reviews) require `limit ≤ 50`; `public_profiles` cannot be listed.
- Default deny for everything else, including legacy Gaming Hub collections.

Document-access calls per request stay ≤ 4 (limit is 10).

## Indexes
See `firestore.indexes.json`: services (status+createdAt, status+category+createdAt, sellerId+createdAt, sellerId+status+createdAt), orders (buyerId/sellerId+createdAt), conversations (participantIds array-contains + updatedAt), reviews (serviceId/sellerId+createdAt), reports (status+createdAt).

## Cost notes (Spark)
Marketplace page = ≤12 reads; opening a service adds ≤20 review reads; provider page ≤ 1+20+20; orders ≤100; each message send = 2 writes plus a few transaction and rule-lookup reads. Rules `get`/`exists` calls are billed as reads on writes (≤4 per write).


## Added in the global release
- `public_profiles` also hold country, providerType, businessName, policyAcceptedAt (onboarding gate for publishing).
- `provider_verifications/{uid}` (admin-written; presence = verified), `verification_requests/{uid}` (owner request, admin decision), `moderation_log/{id}` (admin append-only).
- Rating aggregates change only in the same atomic write as a review (`lastReviewId` + `getAfter`).
- Conversations carry `lastSenderId` and a per-member `readAt` map for unread dots.
- Locale, time zone and language are stored per device in localStorage.
