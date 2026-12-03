/**
 * Firestore data-access layer for GameMarket.
 *
 * Cost notes (Firebase Spark): every list is bounded with limit(); marketplace
 * discovery is cursor-paginated; the only realtime listener is the open
 * conversation (see subscribeToMessages) and callers must unsubscribe it.
 */
import {
  Timestamp, addDoc, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query,
  runTransaction, serverTimestamp, setDoc, startAfter, updateDoc, where,
  type DocumentData, type QueryDocumentSnapshot
} from 'firebase/firestore';
import { db, auth } from './firebase.js';
import type {
  ChatMessage, Conversation, Listing, ListingCategory, ListingStatus, Order, OrderStatus,
  ProviderType, ProviderVerification, PublicProfile, ReportTargetType, Restriction, Review, VerificationRequest
} from '../types.js';
import {
  applyRating, availableOrderActions, canBuyerCancelWhenSellerRestricted, canTransitionOrder, conversationDocId, normalizeHighlights,
  normalizePortfolioLinks, normalizeSkills, normalizeTags, providerReadiness, reportDocId,
  defaultDueAt, validateDeliveryNote, validateMessageText, validateOrderBrief, validateProfileUpdate,
  validateReport, validateReview, validateSafeDueDate, validateServiceDraft, validateVerificationNote,
  STAGE_KEYS, type ServiceDraft
} from './marketplaceValidation.js';
import { toMillis } from './international.js';

export type ServiceCategory = ListingCategory;
export type MarketplaceService = Listing;
export type MarketplaceOrder = Order;
export type { OrderStatus };

export const PAGE_SIZE = 12;

function requireUser() {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  return user;
}

function assertValid(result: { isValid: boolean; errors: string[] }) {
  if (!result.isValid) throw new Error(result.errors.join(' '));
}

/** Turns Firebase errors into messages a person can act on. */
export function describeError(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'permission-denied') {
    return auth.currentUser
      ? 'You do not have permission to do that (your account may be restricted, or the item changed). Refresh and try again.'
      : 'GameMarket could not read this data. If you are the project owner, the Firestore security rules may not be published to this Firebase project yet (see the README, "Publish the rules").';
  }
  if (code === 'unavailable') return 'You appear to be offline. Check your connection and try again.';
  if (code === 'failed-precondition') return 'This view needs a Firestore index that is not deployed yet. See the README (Firestore indexes).';
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

const withId = <T,>(d: QueryDocumentSnapshot<DocumentData>) => ({ id: d.id, ...d.data() } as T);

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

export async function getPublicProfile(uid: string): Promise<PublicProfile | null> {
  const snap = await getDoc(doc(db, 'public_profiles', uid));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    uid,
    displayName: String(d.displayName ?? 'Member'),
    bio: typeof d.bio === 'string' ? d.bio : '',
    skills: Array.isArray(d.skills) ? d.skills.filter((x: unknown) => typeof x === 'string') : [],
    location: typeof d.location === 'string' ? d.location : '',
    country: typeof d.country === 'string' ? d.country : '',
    providerType: d.providerType === 'individual' || d.providerType === 'business' ? d.providerType : undefined,
    businessName: typeof d.businessName === 'string' ? d.businessName : undefined,
    portfolioLinks: Array.isArray(d.portfolioLinks) ? d.portfolioLinks.filter((x: unknown) => typeof x === 'string') : [],
    policyAcceptedAt: d.policyAcceptedAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt
  };
}

/** Creates the public profile on first sign-in; returns the stored profile either way. */
export async function ensurePublicProfile(uid: string, nameHint: string, country?: string): Promise<PublicProfile> {
  const existing = await getPublicProfile(uid);
  if (existing) return existing;
  const hint = nameHint.trim();
  const displayName = (hint.length >= 2 ? hint : 'Member').slice(0, 30); // the rules require 2–30 characters
  await setDoc(doc(db, 'public_profiles', uid), {
    displayName, bio: '', skills: [], location: '',
    ...(country ? { country } : {}),
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  return (await getPublicProfile(uid)) ?? { uid, displayName, bio: '', skills: [], location: '', country: country ?? '', portfolioLinks: [] };
}

export interface ProfileInput {
  displayName: string; bio: string; skills: string[]; location: string;
  country: string; providerType?: ProviderType; businessName?: string;
  portfolioLinks?: string[];
  /** Tick to accept the provider policies (recorded once, with server time). */
  acceptPolicy?: boolean;
}

export async function updatePublicProfile(input: ProfileInput) {
  const user = requireUser();
  const existing = await getPublicProfile(user.uid);
  if (!existing) throw new Error('Your profile is not set up yet. Sign out and in again.');
  const portfolioLinks = input.portfolioLinks !== undefined
    ? normalizePortfolioLinks(input.portfolioLinks)
    : (existing.portfolioLinks ?? []);
  const clean = {
    displayName: input.displayName.trim(),
    bio: input.bio.trim(),
    location: input.location.trim(),
    skills: normalizeSkills(input.skills),
    country: input.country,
    providerType: input.providerType,
    businessName: (input.businessName ?? '').trim(),
    portfolioLinks
  };
  assertValid(validateProfileUpdate(clean, existing, Boolean(input.acceptPolicy)));
  const payload: Record<string, unknown> = {
    displayName: clean.displayName, bio: clean.bio, location: clean.location, skills: clean.skills,
    updatedAt: serverTimestamp()
  };
  if (clean.country) payload.country = clean.country;
  if (clean.providerType) payload.providerType = clean.providerType;
  if (clean.providerType === 'business') payload.businessName = clean.businessName;
  if (portfolioLinks.length) payload.portfolioLinks = portfolioLinks;
  if (existing.policyAcceptedAt) payload.policyAcceptedAt = existing.policyAcceptedAt;
  else if (input.acceptPolicy) payload.policyAcceptedAt = serverTimestamp();
  // setDoc (not merge) keeps the document exactly equal to what the rules validate.
  await setDoc(doc(db, 'public_profiles', user.uid), {
    ...payload,
    ...(existing.createdAt ? { createdAt: existing.createdAt } : {})
  });
}

async function currentDisplayName(): Promise<string> {
  const user = requireUser();
  const profile = await getPublicProfile(user.uid);
  if (!profile) throw new Error('Your profile is not set up yet. Open Profile to complete it.');
  return profile.displayName;
}

/** Moderation notice for the signed-in user, if any (1 read per session). */
export async function getMyRestriction(): Promise<Restriction | null> {
  const user = requireUser();
  const snap = await getDoc(doc(db, 'restrictions', user.uid));
  return snap.exists() ? ({ uid: user.uid, ...snap.data() } as Restriction) : null;
}

/** Checks the authenticated restriction-status indicator for an account without exposing private moderation info. */
export async function isAccountRestrictedStatus(uid: string): Promise<boolean> {
  if (!uid || !auth.currentUser) return false;
  try {
    const snap = await getDoc(doc(db, 'restriction_statuses', uid));
    return snap.exists() && snap.data()?.restricted === true;
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') return false;
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Provider verification                                               */
/* ------------------------------------------------------------------ */

/** A verified badge may be shown ONLY when an administrator wrote this document. */
export async function getVerification(uid: string): Promise<ProviderVerification | null> {
  try {
    const snap = await getDoc(doc(db, 'provider_verifications', uid));
    return snap.exists() ? ({ uid, ...snap.data() } as ProviderVerification) : null;
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') return null;
    throw e;
  }
}

export async function getMyVerificationRequest(): Promise<VerificationRequest | null> {
  const user = requireUser();
  const snap = await getDoc(doc(db, 'verification_requests', user.uid));
  return snap.exists() ? ({ uid: user.uid, ...snap.data() } as VerificationRequest) : null;
}

/** Submits (or resubmits after a rejection) a request for the verified badge. Approval is manual. */
export async function submitVerificationRequest(note: string) {
  const user = requireUser();
  assertValid(validateVerificationNote(note));
  const profile = await getPublicProfile(user.uid);
  const readiness = providerReadiness(profile);
  if (!profile || !readiness.ready) throw new Error(`Complete your provider profile first (missing: ${readiness.missing.join(', ')}).`);
  const ref = doc(db, 'verification_requests', user.uid);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    if (!['rejected', 'revoked'].includes(existing.data().status)) throw new Error('You already have a verification request on file.');
    await updateDoc(ref, { note: note.trim(), status: 'pending', updatedAt: serverTimestamp() });
    return;
  }
  await setDoc(ref, {
    displayName: profile.displayName, providerType: profile.providerType, country: profile.country,
    note: note.trim(), status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
}

/* ------------------------------------------------------------------ */
/* Services                                                            */
/* ------------------------------------------------------------------ */

export interface ServicePage {
  items: Listing[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export type ServiceSort = 'newest' | 'top_rated';

/**
 * Discovery query. Price sorting is intentionally NOT offered: listings are priced in many
 * currencies and GameMarket never converts between them.
 */
export async function listServices(options: {
  category?: ServiceCategory; country?: string; sort?: ServiceSort;
  cursor?: QueryDocumentSnapshot<DocumentData> | null; pageSize?: number;
} = {}): Promise<ServicePage> {
  const pageSize = options.pageSize ?? PAGE_SIZE;
  const order = options.sort === 'top_rated' ? orderBy('ratingAvg', 'desc') : orderBy('createdAt', 'desc');
  const constraints = [
    where('status', '==', 'active'),
    ...(options.category ? [where('category', '==', options.category)] : []),
    ...(options.country ? [where('sellerCountry', '==', options.country)] : []),
    order,
    ...(options.cursor ? [startAfter(options.cursor)] : []),
    limit(pageSize)
  ];
  const snap = await getDocs(query(collection(db, 'services'), ...constraints));
  return {
    items: snap.docs.map(d => withId<Listing>(d)),
    cursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : options.cursor ?? null,
    hasMore: snap.docs.length === pageSize
  };
}

export async function getService(serviceId: string): Promise<Listing | null> {
  try {
    const snap = await getDoc(doc(db, 'services', serviceId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Listing) : null;
  } catch (e) {
    // Rules deny reads of missing or non-public listings; treat both as "not available".
    if ((e as { code?: string }).code === 'permission-denied') return null;
    throw e;
  }
}

/** Active listings of one provider (public provider page). */
export async function listActiveServicesBySeller(sellerId: string): Promise<Listing[]> {
  const snap = await getDocs(query(
    collection(db, 'services'),
    where('sellerId', '==', sellerId), where('status', '==', 'active'),
    orderBy('createdAt', 'desc'), limit(20)
  ));
  return snap.docs.map(d => withId<Listing>(d));
}

/** All of the signed-in provider's listings, including paused and removed ones. */
export async function listMyServices(): Promise<Listing[]> {
  const user = requireUser();
  const snap = await getDocs(query(collection(db, 'services'), where('sellerId', '==', user.uid), orderBy('createdAt', 'desc'), limit(50)));
  return snap.docs.map(d => withId<Listing>(d));
}

export type ServiceInput = ServiceDraft;

function cleanServiceFields(input: ServiceInput) {
  return {
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category as ListingCategory,
    game: (input.game ?? '').trim().slice(0, 50),
    pricingType: input.pricingType as 'fixed' | 'starting_at',
    priceAmount: input.priceAmount,
    currency: input.currency,
    deliveryDays: input.deliveryDays,
    tags: normalizeTags(input.tags),
    highlights: normalizeHighlights(input.highlights ?? [])
  };
}

export async function createService(input: ServiceInput): Promise<string> {
  const user = requireUser();
  assertValid(validateServiceDraft(input));
  const profile = await getPublicProfile(user.uid);
  const readiness = providerReadiness(profile);
  if (!profile || !readiness.ready) {
    throw new Error(`Finish your provider profile in Seller Studio before publishing (missing: ${readiness.missing.join(', ')}).`);
  }
  const ref = await addDoc(collection(db, 'services'), {
    sellerId: user.uid, sellerName: profile.displayName, sellerCountry: profile.country,
    ...cleanServiceFields(input),
    status: 'active', ratingCount: 0, ratingSum: 0, ratingAvg: 0,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function updateService(serviceId: string, input: ServiceInput) {
  requireUser();
  assertValid(validateServiceDraft(input));
  await updateDoc(doc(db, 'services', serviceId), { ...cleanServiceFields(input), updatedAt: serverTimestamp() });
}

export async function setServiceStatus(serviceId: string, status: Extract<ListingStatus, 'active' | 'paused'>) {
  requireUser();
  if (status !== 'active' && status !== 'paused') throw new Error('Invalid listing status.');
  await updateDoc(doc(db, 'services', serviceId), { status, updatedAt: serverTimestamp() });
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

let cachedOffsetMs = 0;
let cachedOffsetAt = 0;
let offsetSynced = false;

/**
 * Estimates clock skew against the same-origin server HTTP `Date` header (0 Firestore reads/writes).
 * Falls back cleanly to the device clock when offline or in non-HTTP test environments.
 */
export async function estimateServerNow(force = false): Promise<{ nowMs: number; offsetMs: number; synced: boolean }> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return { nowMs: Date.now(), offsetMs: 0, synced: false };
  }
  if (!force && cachedOffsetAt && Date.now() - cachedOffsetAt < 60_000) {
    return { nowMs: Date.now() + cachedOffsetMs, offsetMs: cachedOffsetMs, synced: offsetSynced };
  }
  try {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 2500) : undefined;
    try {
      const before = Date.now();
      const res = await fetch(`${window.location.origin}/`, {
        method: 'HEAD', cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {})
      });
      const after = Date.now();
      const dateHeader = res.headers.get('date');
      const serverMs = dateHeader ? Date.parse(dateHeader) : NaN;
      if (Number.isFinite(serverMs) && serverMs > 1_700_000_000_000) {
        const midpoint = Math.round((before + after) / 2);
        cachedOffsetMs = serverMs - midpoint;
        cachedOffsetAt = after;
        offsetSynced = true;
      }
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
    }
  } catch {
    // Keep last known offset or fall back to 0 without failing user actions.
  }
  return { nowMs: Date.now() + cachedOffsetMs, offsetMs: cachedOffsetMs, synced: offsetSynced };
}

export async function createOrder(service: Listing, brief: string): Promise<string> {
  const user = requireUser();
  if (service.sellerId === user.uid) throw new Error('You cannot order your own service.');
  if (service.status !== 'active') throw new Error('This service is not currently available.');
  assertValid(validateOrderBrief(brief));
  const buyerName = await currentDisplayName();
  try {
    const ref = await addDoc(collection(db, 'orders'), {
      serviceId: service.id, serviceTitle: service.title, priceAmount: service.priceAmount,
      currency: service.currency, pricingType: service.pricingType, deliveryDays: service.deliveryDays,
      buyerId: user.uid, buyerName, sellerId: service.sellerId, sellerName: service.sellerName,
      brief: brief.trim(), status: 'requested',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    return ref.id;
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') {
      throw new Error('This order could not be placed. The service may have changed, or either your account or the provider is currently unavailable.');
    }
    throw e;
  }
}

/** Orders the user placed or received (two bounded queries, merged and sorted newest first). */
export async function listMyOrders(): Promise<Order[]> {
  const user = requireUser();
  const [asBuyer, asSeller] = await Promise.all([
    getDocs(query(collection(db, 'orders'), where('buyerId', '==', user.uid), orderBy('createdAt', 'desc'), limit(50))),
    getDocs(query(collection(db, 'orders'), where('sellerId', '==', user.uid), orderBy('createdAt', 'desc'), limit(50)))
  ]);
  const merged = new Map<string, Order>();
  [...asBuyer.docs, ...asSeller.docs].forEach(d => merged.set(d.id, withId<Order>(d)));
  return [...merged.values()].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

/**
 * Moves an order to `next`, atomically re-reading it first so two clients cannot apply
 * conflicting transitions. Mirrors the rules: the actor is derived from the stored order,
 * never from the UI.
 */
export async function updateOrderStatus(
  orderId: string,
  next: OrderStatus,
  options: { deliveryNote?: string; dueAtMs?: number; useStandardDelivery?: boolean } = {}
) {
  const user = requireUser();
  if (next === 'delivered') assertValid(validateDeliveryNote(options.deliveryNote ?? ''));
  const clock = next === 'accepted' ? await estimateServerNow() : null;
  let resolvedDueAtMs = options.dueAtMs ?? NaN;
  if (next === 'accepted' && !options.useStandardDelivery) {
    assertValid(validateSafeDueDate(resolvedDueAtMs, clock?.nowMs));
  }
  const ref = doc(db, 'orders', orderId);
  try {
    await runTransaction(db, async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists()) throw new Error('Order not found.');
      const data = snap.data();
      const actor = data.sellerId === user.uid ? 'seller' : data.buyerId === user.uid ? 'buyer' : null;
      if (!actor) throw new Error('You are not part of this order.');
      const currentStatus = data.status as OrderStatus;
      let sellerRestricted = false;
      if (actor === 'buyer' && next === 'cancelled' && canBuyerCancelWhenSellerRestricted(currentStatus)) {
        const statusSnap = await transaction.get(doc(db, 'restriction_statuses', String(data.sellerId)));
        sellerRestricted = statusSnap.exists() && statusSnap.data()?.restricted === true;
      }
      if (!canTransitionOrder(currentStatus, next, actor, { sellerRestricted })) {
        const allowed = availableOrderActions(currentStatus, actor, { sellerRestricted });
        throw new Error(allowed.length ? 'That order status change is not allowed right now.' : 'This order can no longer be changed by you.');
      }
      const stageKey = STAGE_KEYS[next];
      const update: Record<string, unknown> = { status: next, updatedAt: serverTimestamp() };
      if (stageKey) update[stageKey] = serverTimestamp();
      if (next === 'accepted') {
        if (options.useStandardDelivery) {
          resolvedDueAtMs = defaultDueAt(Number(data.deliveryDays) || 1, clock?.nowMs ?? Date.now());
        }
        assertValid(validateSafeDueDate(resolvedDueAtMs, clock?.nowMs));
        update.dueAt = Timestamp.fromMillis(resolvedDueAtMs);
      }
      if (next === 'delivered') update.deliveryNote = (options.deliveryNote ?? '').trim();
      transaction.update(ref, update);
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') {
      throw new Error('This order update was rejected (your account may be restricted, or the deadline/status is no longer valid). Refresh and try again.');
    }
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Reviews                                                             */
/* ------------------------------------------------------------------ */

export async function listReviewsForService(serviceId: string): Promise<Review[]> {
  const snap = await getDocs(query(collection(db, 'reviews'), where('serviceId', '==', serviceId), orderBy('createdAt', 'desc'), limit(20)));
  return snap.docs.map(d => withId<Review>(d));
}

export async function listReviewsForSeller(sellerId: string): Promise<Review[]> {
  const snap = await getDocs(query(collection(db, 'reviews'), where('sellerId', '==', sellerId), orderBy('createdAt', 'desc'), limit(20)));
  return snap.docs.map(d => withId<Review>(d));
}

export async function hasReview(orderId: string): Promise<boolean> {
  return (await getDoc(doc(db, 'reviews', orderId))).exists();
}

/**
 * Creates the review AND bumps the listing's rating aggregate in one atomic transaction. The
 * rules accept the aggregate change only together with a genuine review, so a rating can never
 * be invented or edited by anyone.
 */
export async function createReview(order: Order, rating: number, comment: string) {
  const user = requireUser();
  if (order.buyerId !== user.uid || order.status !== 'completed') throw new Error('Only the buyer of a completed order can leave a review.');
  assertValid(validateReview(rating, comment));
  const reviewRef = doc(db, 'reviews', order.id);
  const serviceRef = doc(db, 'services', order.serviceId);
  await runTransaction(db, async transaction => {
    const [existing, service] = await Promise.all([transaction.get(reviewRef), transaction.get(serviceRef)]);
    if (existing.exists()) throw new Error('A review already exists for this order.');
    if (!service.exists()) throw new Error('This listing is no longer available to review.');
    const aggregate = applyRating(service.data() as { ratingCount?: number; ratingSum?: number }, rating);
    transaction.set(reviewRef, {
      orderId: order.id, serviceId: order.serviceId, sellerId: order.sellerId,
      buyerId: user.uid, buyerName: order.buyerName, rating, comment: comment.trim(),
      createdAt: serverTimestamp()
    });
    transaction.update(serviceRef, { ...aggregate, lastReviewId: order.id });
  });
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export async function createReport(targetType: ReportTargetType, targetId: string, reason: string, details: string) {
  const user = requireUser();
  assertValid(validateReport(targetType, targetId, reason, details, user.uid));
  try {
    await setDoc(doc(db, 'reports', reportDocId(user.uid, targetType, targetId)), {
      reporterId: user.uid, targetType, targetId, reason: reason.trim(),
      details: details.trim(), createdAt: serverTimestamp(), status: 'open'
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') {
      throw new Error('You have already reported this, or reporting is unavailable for your account.');
    }
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Messaging                                                           */
/* ------------------------------------------------------------------ */

const inFlightConversations = new Map<string, Promise<string>>();

/** Creates the conversation about a listing if needed and returns its ID (deduplicates concurrent calls). */
export async function startConversation(otherUserId: string, serviceId: string): Promise<string> {
  const user = requireUser();
  if (otherUserId === user.uid) throw new Error('You cannot message yourself.');
  const conversationId = conversationDocId(user.uid, otherUserId, serviceId);
  const existingCall = inFlightConversations.get(conversationId);
  if (existingCall) return existingCall;

  const ref = doc(db, 'conversations', conversationId);
  const ids = [user.uid, otherUserId].sort();
  const task = (async () => {
    try {
      await runTransaction(db, async transaction => {
        const [existing, own, other] = await Promise.all([
          transaction.get(ref),
          transaction.get(doc(db, 'public_profiles', user.uid)),
          transaction.get(doc(db, 'public_profiles', otherUserId))
        ]);
        if (existing.exists()) return;
        if (!own.exists() || !other.exists()) throw new Error('The selected member profile is unavailable.');
        transaction.set(ref, {
          participantIds: ids,
          participantNames: {
            [user.uid]: String(own.data().displayName).slice(0, 30),
            [otherUserId]: String(other.data().displayName).slice(0, 30)
          },
          contextServiceId: serviceId, lastMessage: '', lastSenderId: '', readAt: {},
          createdAt: serverTimestamp(), updatedAt: serverTimestamp()
        });
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'permission-denied') {
        throw new Error('This conversation could not be started. Buyers start conversations about a listing; providers can reply once the buyer has written, and restricted accounts cannot message.');
      }
      throw e;
    }
    return conversationId;
  })().finally(() => {
    inFlightConversations.delete(conversationId);
  });
  inFlightConversations.set(conversationId, task);
  return task;
}

/** Checks directly if a conversation already exists for this participant (useful if list cache is bounded). */
export async function hasConversation(conversationId: string): Promise<boolean> {
  requireUser();
  try {
    return (await getDoc(doc(db, 'conversations', conversationId))).exists();
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') return false;
    throw e;
  }
}

export async function sendMessage(conversationId: string, text: string) {
  const user = requireUser();
  assertValid(validateMessageText(text));
  const body = text.trim();
  const conversationRef = doc(db, 'conversations', conversationId);
  const messageRef = doc(collection(conversationRef, 'messages'));
  await runTransaction(db, async transaction => {
    const conversation = await transaction.get(conversationRef);
    if (!conversation.exists() || !conversation.data().participantIds?.includes(user.uid)) {
      throw new Error('Conversation not found or access denied.');
    }
    transaction.set(messageRef, { senderId: user.uid, text: body, createdAt: serverTimestamp() });
    transaction.update(conversationRef, { lastMessage: body.slice(0, 160), lastSenderId: user.uid, updatedAt: serverTimestamp() });
  });
}

/** Records that the signed-in user has read the conversation (writes only their own key). */
export async function markConversationRead(conversationId: string) {
  const user = requireUser();
  try {
    await updateDoc(doc(db, 'conversations', conversationId), { [`readAt.${user.uid}`]: serverTimestamp() });
  } catch {
    // Read markers are a convenience; never block the conversation if one fails.
  }
}

export async function listMyConversations(): Promise<Conversation[]> {
  const user = requireUser();
  const snap = await getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', user.uid), orderBy('updatedAt', 'desc'), limit(50)));
  return snap.docs.map(d => withId<Conversation>(d));
}

/**
 * Live listener for the newest 50 messages of ONE open conversation.
 * Returns an unsubscribe function; callers must invoke it on unmount/switch.
 */
export function subscribeToMessages(
  conversationId: string,
  onMessages: (messages: ChatMessage[]) => void,
  onError: (message: string) => void
): () => void {
  const q = query(collection(db, 'conversations', conversationId, 'messages'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    snapshot => onMessages(snapshot.docs.map(d => withId<ChatMessage>(d)).reverse()),
    error => onError(describeError(error, 'Unable to receive messages.'))
  );
}
