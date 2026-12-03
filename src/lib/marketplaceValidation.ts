/**
 * Pure marketplace logic: validation, order-transition policy, ID builders and
 * review/search helpers. No Firebase imports, so it is unit-testable anywhere.
 *
 * Every rule here that has a server-side twin MUST stay in sync with
 * `firestore.rules`. The rules are the authority; this module only gives the
 * user early, friendly feedback.
 */
import type {
  ListingCategory, Listing, OrderActor, OrderStatus, PricingType, ProviderType, ReportTargetType
} from '../types.js';
import { COUNTRY_CODES, CURRENCY_CODES, currencyDigits, isCountryCode, isCurrencyCode, toMillis } from './international.js';

export type ServiceCategory = ListingCategory;

export const SERVICE_CATEGORIES: ServiceCategory[] = [
  'coaching', 'graphics_design', 'video_editing',
  'tournaments_events', 'community', 'other'
];

export const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  coaching: 'Coaching',
  graphics_design: 'Graphics & design',
  video_editing: 'Video editing',
  tournaments_events: 'Tournaments & events',
  community: 'Community',
  other: 'Other'
};

export const PROVIDER_TYPES: ProviderType[] = ['individual', 'business'];
export const PRICING_TYPES: PricingType[] = ['fixed', 'starting_at'];

/* ------------------------------------------------------------------ */
/* Order lifecycle                                                     */
/* ------------------------------------------------------------------ */

/** Transitions only the provider (seller) may perform. */
export const SELLER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ['accepted', 'declined', 'cancelled'],
  accepted: ['in_progress', 'cancelled'],
  declined: [],
  in_progress: ['delivered', 'cancelled'],
  delivered: [],
  completed: [],
  cancelled: []
};

/** Transitions only the buyer may perform. */
export const BUYER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ['cancelled'],
  accepted: [],
  declined: [],
  in_progress: [],
  delivered: ['completed'],
  completed: [],
  cancelled: []
};

export const ORDER_STATUSES: OrderStatus[] = [
  'requested', 'accepted', 'declined', 'in_progress', 'delivered', 'completed', 'cancelled'
];

/** Union of both actors' transitions (kept for backwards compatibility). */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = Object.fromEntries(
  ORDER_STATUSES.map(s => [s, [...SELLER_TRANSITIONS[s], ...BUYER_TRANSITIONS[s]]])
) as Record<OrderStatus, OrderStatus[]>;

export interface OrderTransitionContext {
  sellerRestricted?: boolean;
}

export function canTransitionOrder(
  current: OrderStatus,
  next: OrderStatus,
  actor: OrderActor,
  context: OrderTransitionContext = {}
): boolean {
  const table = actor === 'seller' ? SELLER_TRANSITIONS : BUYER_TRANSITIONS;
  if (table[current]?.includes(next)) return true;
  if (actor === 'buyer' && next === 'cancelled' && context.sellerRestricted && canBuyerCancelWhenSellerRestricted(current)) {
    return true;
  }
  return false;
}

/** Actions a given participant can take on an order in its current state. */
export function availableOrderActions(
  status: OrderStatus,
  actor: OrderActor,
  context: OrderTransitionContext = {}
): OrderStatus[] {
  const table = actor === 'seller' ? SELLER_TRANSITIONS : BUYER_TRANSITIONS;
  const actions = [...(table[status] ?? [])];
  if (actor === 'buyer' && context.sellerRestricted && canBuyerCancelWhenSellerRestricted(status) && !actions.includes('cancelled')) {
    actions.push('cancelled');
  }
  return actions;
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return ORDER_TRANSITIONS[status].length === 0;
}

/** Whether an administrator may step in to cancel an unresolved order (e.g. restricted provider). */
export function canAdminResolveOrder(status: OrderStatus): boolean {
  return status === 'requested' || status === 'accepted' || status === 'in_progress' || status === 'delivered';
}

/** Whether an active buyer may cancel an existing order if the provider is currently restricted. */
export function canBuyerCancelWhenSellerRestricted(status: OrderStatus): boolean {
  return status === 'requested' || status === 'accepted' || status === 'in_progress' || status === 'delivered';
}

/** The order document key that records when each status was entered (set together with the status). */
export const STAGE_KEYS: Partial<Record<OrderStatus, string>> = {
  accepted: 'acceptedAt', in_progress: 'startedAt', delivered: 'deliveredAt',
  completed: 'completedAt', declined: 'declinedAt', cancelled: 'cancelledAt'
};

export const PROGRESS_STEPS: OrderStatus[] = ['requested', 'accepted', 'in_progress', 'delivered', 'completed'];

export interface ProgressStep { status: OrderStatus; done: boolean; current: boolean }
export interface OrderProgress { steps: ProgressStep[]; terminal: 'declined' | 'cancelled' | null }

/** Drives the progress tracker on an order. Declined/cancelled orders stop where they ended. */
export function orderProgress(status: OrderStatus): OrderProgress {
  if (status === 'declined' || status === 'cancelled') {
    return { steps: PROGRESS_STEPS.map(s => ({ status: s, done: s === 'requested', current: false })), terminal: status };
  }
  const index = PROGRESS_STEPS.indexOf(status);
  return {
    steps: PROGRESS_STEPS.map((s, i) => ({ status: s, done: i < index || status === 'completed', current: i === index && status !== 'completed' })),
    terminal: null
  };
}

/** Tabs on the Orders screen. */
export type OrderGroup = 'all' | 'ongoing' | 'completed' | 'cancelled';
export function orderGroupOf(status: OrderStatus): Exclude<OrderGroup, 'all'> {
  if (status === 'completed') return 'completed';
  if (status === 'declined' || status === 'cancelled') return 'cancelled';
  return 'ongoing';
}

/* Deadlines ---------------------------------------------------------- */

export const MAX_DUE_DAYS = 90;
const DAY_MS = 86_400_000;
/** Margin kept clear of the 0-second / 90-day boundaries so minor clock skew or latency doesn't reject valid deadlines. */
export const DUE_SAFETY_MARGIN_MS = 5 * 60_000;

/** Suggested deadline when accepting: `deliveryDays` from now, rounded to the next whole hour and clamped safely inside `(now, now + 90d]`. */
export function defaultDueAt(deliveryDays: number, now = Date.now()): number {
  const raw = now + Math.max(1, deliveryDays) * DAY_MS;
  const rounded = Math.ceil(raw / 3_600_000) * 3_600_000;
  return clampDueAtForRule(rounded, now);
}

/** Clamps a timestamp safely inside the Firestore rule window `(now + 1 min, now + 90d - 5 min]`. */
export function clampDueAtForRule(dueAtMs: number, now = Date.now()): number {
  const minMs = now + 60_000;
  const maxMs = now + MAX_DUE_DAYS * DAY_MS - DUE_SAFETY_MARGIN_MS;
  return Math.min(Math.max(dueAtMs, minMs), maxMs);
}

export function validateDueDate(dueAtMs: number, now = Date.now()): ValidationResult {
  if (!Number.isFinite(dueAtMs)) return result(['Choose a deadline date and time.']);
  if (dueAtMs <= now) return result(['The deadline must be in the future.']);
  if (dueAtMs > now + MAX_DUE_DAYS * DAY_MS) return result([`The deadline can be at most ${MAX_DUE_DAYS} days away.`]);
  return result([]);
}

/** Strict client check before accepting: ensures a small buffer against network latency and minor clock drift. */
export function validateSafeDueDate(dueAtMs: number, now = Date.now()): ValidationResult {
  const base = validateDueDate(dueAtMs, now);
  if (!base.isValid) return base;
  if (dueAtMs < now + 60_000) return result(['Choose a deadline at least 1 minute in the future.']);
  if (dueAtMs > now + MAX_DUE_DAYS * DAY_MS - DUE_SAFETY_MARGIN_MS) {
    return result([`Choose a deadline at least 5 minutes before the ${MAX_DUE_DAYS}-day limit to allow for clock differences.`]);
  }
  return result([]);
}

/* ------------------------------------------------------------------ */
/* Generic validation                                                  */
/* ------------------------------------------------------------------ */

export interface ValidationResult { isValid: boolean; errors: string[]; }
const result = (errors: string[]): ValidationResult => ({ isValid: errors.length === 0, errors });

export const LIMITS = {
  title: { min: 8, max: 90 },
  description: { min: 30, max: 1600 },
  game: { max: 50 },
  price: { max: 1_000_000_000 },
  deliveryDays: { min: 1, max: 60 },
  tags: { maxCount: 8, maxLength: 24 },
  highlights: { maxCount: 5, maxLength: 80 },
  displayName: { min: 2, max: 30 },
  businessName: { min: 2, max: 60 },
  bio: { max: 300 },
  location: { max: 50 },
  skills: { maxCount: 8, maxLength: 24 },
  brief: { min: 20, max: 1200 },
  deliveryNote: { min: 1, max: 1000 },
  message: { min: 1, max: 2000 },
  review: { min: 5, max: 600 },
  reportReason: { min: 3, max: 80 },
  reportDetails: { max: 1000 },
  resolution: { max: 500 },
  orderResolution: { min: 3, max: 500 },
  restrictionReason: { min: 3, max: 300 },
  verificationNote: { min: 20, max: 500 },
  portfolioLinks: { maxCount: 4, minLength: 12, maxLength: 160 }
} as const;

export const ALLOWED_PORTFOLIO_HOSTS = [
  'youtube.com', 'www.youtube.com', 'youtu.be',
  'twitch.tv', 'www.twitch.tv',
  'behance.net', 'www.behance.net',
  'artstation.com', 'www.artstation.com',
  'dribbble.com', 'www.dribbble.com',
  'github.com', 'www.github.com',
  'figma.com', 'www.figma.com',
  'vimeo.com', 'www.vimeo.com'
] as const;

/** Must stay in sync with `validPortfolioUrl` in `firestore.rules`. */
export const PORTFOLIO_URL_REGEX =
  /^https:\/\/(?:www\.)?(?:youtube\.com|youtu\.be|twitch\.tv|behance\.net|artstation\.com|dribbble\.com|github\.com|figma\.com|vimeo\.com)\/[A-Za-z0-9._~/%?&=+#@-]+$/;

export function isValidPortfolioUrl(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (value.length < LIMITS.portfolioLinks.minLength || value.length > LIMITS.portfolioLinks.maxLength) return false;
  if (!PORTFOLIO_URL_REGEX.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    if (!(ALLOWED_PORTFOLIO_HOSTS as readonly string[]).includes(parsed.hostname.toLowerCase())) return false;
    return parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

export function normalizePortfolioLinks(raw: string | string[]): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const value = String(part).trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= LIMITS.portfolioLinks.maxCount) break;
  }
  return out;
}

const len = (s: string) => (typeof s === 'string' ? s.trim().length : 0);

/** Splits a comma-separated input into trimmed, de-duplicated, non-empty items. */
export function normalizeList(raw: string | string[], maxCount: number, maxLength: number): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const value = String(part).trim().slice(0, maxLength);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= maxCount) break;
  }
  return out;
}
export const normalizeTags = (raw: string | string[]) => normalizeList(raw, LIMITS.tags.maxCount, LIMITS.tags.maxLength);
export const normalizeSkills = (raw: string | string[]) => normalizeList(raw, LIMITS.skills.maxCount, LIMITS.skills.maxLength);
/** One highlight per line (or array item). */
export const normalizeHighlights = (raw: string | string[]) =>
  normalizeList(Array.isArray(raw) ? raw : String(raw ?? '').split('\n'), LIMITS.highlights.maxCount, LIMITS.highlights.maxLength);

export function validatePrice(input: { priceAmount: number; currency: string; pricingType: string }): ValidationResult {
  const errors: string[] = [];
  if (!PRICING_TYPES.includes(input.pricingType as PricingType)) errors.push('Choose whether the price is fixed or a starting price.');
  if (!isCurrencyCode(input.currency)) errors.push('Choose a supported currency.');
  const amount = input.priceAmount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) errors.push('Enter a price greater than zero.');
  else if (amount > LIMITS.price.max) errors.push('That price is too large.');
  else if (isCurrencyCode(input.currency)) {
    const digits = currencyDigits(input.currency);
    const scaled = Math.round(amount * 10 ** digits);
    if (Math.abs(scaled - amount * 10 ** digits) > 1e-6) {
      errors.push(digits === 0 ? `${input.currency} has no decimal places.` : `${input.currency} allows at most ${digits} decimal places.`);
    }
  }
  return result(errors);
}

export interface ServiceDraft {
  title: string; description: string; category: string;
  game?: string; deliveryDays: number;
  pricingType: string; priceAmount: number; currency: string;
  tags: string[]; highlights?: string[];
}

export function validateServiceDraft(input: ServiceDraft): ValidationResult {
  const errors: string[] = [];
  const L = LIMITS;
  if (len(input.title) < L.title.min || len(input.title) > L.title.max) errors.push(`Service title must be ${L.title.min}–${L.title.max} characters.`);
  if (len(input.description) < L.description.min || len(input.description) > L.description.max) errors.push('Description must be 30–1,600 characters.');
  if (!SERVICE_CATEGORIES.includes(input.category as ServiceCategory)) errors.push('Choose a valid service category.');
  if (!Number.isInteger(input.deliveryDays) || input.deliveryDays < L.deliveryDays.min || input.deliveryDays > L.deliveryDays.max) errors.push('Delivery time must be between 1 and 60 days.');
  errors.push(...validatePrice(input).errors);
  if ((input.game ?? '').trim().length > L.game.max) errors.push('Game name must be 50 characters or fewer.');
  if (!Array.isArray(input.tags) || input.tags.length > L.tags.maxCount || input.tags.some(t => typeof t !== 'string' || t.trim().length > L.tags.maxLength)) {
    errors.push('Use up to eight tags, each no longer than 24 characters.');
  }
  const highlights = input.highlights ?? [];
  if (!Array.isArray(highlights) || highlights.length > L.highlights.maxCount || highlights.some(h => typeof h !== 'string' || h.trim().length === 0 || h.trim().length > L.highlights.maxLength)) {
    errors.push('Use up to five highlights, each 1–80 characters.');
  }
  return result(errors);
}

export interface ProfileDraft {
  displayName: string; bio: string; location?: string; skills?: string[];
  country?: string; providerType?: string; businessName?: string;
  portfolioLinks?: string[];
}

export function validateProfileDraft(input: ProfileDraft): ValidationResult {
  const errors: string[] = [];
  const L = LIMITS;
  if (len(input.displayName) < L.displayName.min || len(input.displayName) > L.displayName.max) errors.push('Display name must be 2–30 characters.');
  if (len(input.bio) > L.bio.max) errors.push('Bio must be 300 characters or fewer.');
  if (len(input.location ?? '') > L.location.max) errors.push('Location must be 50 characters or fewer.');
  const skills = input.skills ?? [];
  if (skills.length > L.skills.maxCount || skills.some(s => typeof s !== 'string' || s.trim().length > L.skills.maxLength)) {
    errors.push('Use up to eight skills, each no longer than 24 characters.');
  }
  const portfolioLinks = input.portfolioLinks ?? [];
  if (!Array.isArray(portfolioLinks) || portfolioLinks.length > L.portfolioLinks.maxCount || portfolioLinks.some(u => !isValidPortfolioUrl(u))) {
    errors.push('Portfolio links allow up to 4 HTTPS URLs from YouTube, Twitch, Behance, ArtStation, Dribbble, GitHub, Figma, or Vimeo.');
  }
  if (input.country && !isCountryCode(input.country)) errors.push('Choose a valid country.');
  if (input.providerType && !PROVIDER_TYPES.includes(input.providerType as ProviderType)) errors.push('Choose individual or business.');
  if (input.providerType === 'business') {
    const n = len(input.businessName ?? '');
    if (n < L.businessName.min || n > L.businessName.max) errors.push('Business name must be 2–60 characters.');
  }
  return result(errors);
}

/**
 * Prevents profile edits from silently clearing required onboarding fields (`country`, `providerType`,
 * `businessName`) or accepting policies without completing the required fields first.
 */
export function validateProfileUpdate(
  input: ProfileDraft,
  existing: { country?: string; providerType?: string; businessName?: string; policyAcceptedAt?: unknown } | null | undefined,
  acceptPolicy = false
): ValidationResult {
  const base = validateProfileDraft(input);
  const errors = [...base.errors];
  const needsOnboarding = Boolean(existing?.providerType || existing?.policyAcceptedAt || acceptPolicy);
  if ((existing?.country || needsOnboarding) && (!input.country || !isCountryCode(input.country))) {
    errors.push('Country cannot be cleared once set or during provider onboarding.');
  }
  if (needsOnboarding && (!input.providerType || !PROVIDER_TYPES.includes(input.providerType as ProviderType))) {
    errors.push('Provider type (individual or business) is required.');
  }
  return result(errors);
}

export interface ProviderReadiness { ready: boolean; missing: string[] }

/** What a member must complete before they may publish a listing (the rules enforce the same). */
export function providerReadiness(profile: {
  country?: string; providerType?: string; businessName?: string; policyAcceptedAt?: unknown;
} | null | undefined): ProviderReadiness {
  const missing: string[] = [];
  if (!profile) return { ready: false, missing: ['profile'] };
  if (!profile.country || !isCountryCode(profile.country)) missing.push('country');
  if (!profile.providerType || !PROVIDER_TYPES.includes(profile.providerType as ProviderType)) missing.push('provider type');
  if (profile.providerType === 'business' && len(profile.businessName ?? '') < LIMITS.businessName.min) missing.push('business name');
  if (!profile.policyAcceptedAt) missing.push('policy acceptance');
  return { ready: missing.length === 0, missing };
}

export function validateVerificationNote(note: string): ValidationResult {
  const n = len(note);
  return result(n < LIMITS.verificationNote.min || n > LIMITS.verificationNote.max
    ? ['Tell us about your experience or business in 20–500 characters (include any portfolio or website links).'] : []);
}

export function validateOrderBrief(brief: string): ValidationResult {
  const n = len(brief);
  return result(n < LIMITS.brief.min || n > LIMITS.brief.max ? ['Please provide a 20–1,200 character project brief.'] : []);
}

export function validateDeliveryNote(note: string): ValidationResult {
  const n = len(note);
  return result(n < LIMITS.deliveryNote.min || n > LIMITS.deliveryNote.max ? ['Add a delivery note of 1–1,000 characters (for example, where the buyer can access the work).'] : []);
}

export function validateMessageText(text: string): ValidationResult {
  const n = len(text);
  return result(n < LIMITS.message.min || n > LIMITS.message.max ? ['Message must be between 1 and 2,000 characters.'] : []);
}

export function validateReview(rating: number, comment: string): ValidationResult {
  const errors: string[] = [];
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.push('Choose a rating from 1 to 5.');
  const n = len(comment);
  if (n < LIMITS.review.min || n > LIMITS.review.max) errors.push('Review must be between 5 and 600 characters.');
  return result(errors);
}

export function validateReport(targetType: string, targetId: string, reason: string, details: string, reporterId?: string): ValidationResult {
  const errors: string[] = [];
  if (targetType !== 'service' && targetType !== 'user') errors.push('Choose what you are reporting.');
  if (!targetId || !targetId.trim() || targetId.length > 128 || targetId.includes('/')) errors.push('Select something to report.');
  if (reporterId && targetType === 'user' && targetId === reporterId) errors.push('You cannot report yourself.');
  const r = len(reason);
  if (r < LIMITS.reportReason.min || r > LIMITS.reportReason.max) errors.push('Reason must be 3–80 characters.');
  if (len(details) > LIMITS.reportDetails.max) errors.push('Details must be 1,000 characters or fewer.');
  return result(errors);
}

export function validateRestrictionReason(reason: string): ValidationResult {
  const n = len(reason);
  return result(n < LIMITS.restrictionReason.min || n > LIMITS.restrictionReason.max ? ['Give a reason of 3–300 characters.'] : []);
}

export function validateOrderResolution(note: string): ValidationResult {
  const n = len(note);
  return result(n < LIMITS.orderResolution.min || n > LIMITS.orderResolution.max ? ['Give a resolution note of 3–500 characters.'] : []);
}

/* ------------------------------------------------------------------ */
/* Deterministic document IDs (must match firestore.rules)             */
/* ------------------------------------------------------------------ */

/** `<smallerUid>_<largerUid>_<serviceId>` — one conversation per pair per listing. */
export function conversationDocId(uidA: string, uidB: string, serviceId: string): string {
  const [first, second] = [uidA, uidB].sort();
  return `${first}_${second}_${serviceId}`;
}

/** `<reporterId>_<targetType>_<targetId>` — a user can report a target only once. */
export function reportDocId(reporterId: string, targetType: ReportTargetType, targetId: string): string {
  return `${reporterId}_${targetType}_${targetId}`;
}

/* ------------------------------------------------------------------ */
/* Ratings, unread state and search                                    */
/* ------------------------------------------------------------------ */

export interface RatingAggregate { ratingCount: number; ratingSum: number; ratingAvg: number }

/**
 * The aggregate a listing must carry after one more review. The rules accept a listing update by a
 * buyer ONLY if it equals this and arrives in the same atomic write as a genuine review.
 */
export function applyRating(current: { ratingCount?: number; ratingSum?: number }, rating: number): RatingAggregate {
  const ratingCount = (current.ratingCount ?? 0) + 1;
  const ratingSum = (current.ratingSum ?? 0) + rating;
  return { ratingCount, ratingSum, ratingAvg: ratingSum / ratingCount };
}

export interface RatingSummary { count: number; average: number | null }

/** Rating of a single listing from its stored aggregate. */
export function ratingOf(listing: { ratingCount?: number; ratingSum?: number }): RatingSummary {
  const count = listing.ratingCount ?? 0;
  if (!count) return { count: 0, average: null };
  return { count, average: Math.round(((listing.ratingSum ?? 0) / count) * 10) / 10 };
}

/** A provider's rating across all of their listings (weighted by review count). */
export function combinedRating(listings: { ratingCount?: number; ratingSum?: number }[]): RatingSummary {
  let count = 0;
  let sum = 0;
  for (const l of listings) { count += l.ratingCount ?? 0; sum += l.ratingSum ?? 0; }
  return count ? { count, average: Math.round((sum / count) * 10) / 10 } : { count: 0, average: null };
}

/** Summarises reviews that were loaded individually (used for the review list on a page). */
export function summarizeReviews(reviews: { rating: number }[]): RatingSummary {
  const valid = reviews.filter(r => Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5);
  if (valid.length === 0) return { count: 0, average: null };
  const sum = valid.reduce((acc, r) => acc + r.rating, 0);
  return { count: valid.length, average: Math.round((sum / valid.length) * 10) / 10 };
}

/** Shortens big counts for badges, e.g. 1200 → `1.2k`. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  return `${Math.round(n / 100) / 10}k`;
}

/** True when the newest message came from the other person and is newer than my last read. */
export function isConversationUnread(
  conversation: { lastSenderId?: string; updatedAt?: unknown; readAt?: Record<string, unknown> },
  uid: string
): boolean {
  if (!conversation.lastSenderId || conversation.lastSenderId === uid) return false;
  return toMillis(conversation.updatedAt) > toMillis(conversation.readAt?.[uid]);
}

export function filterServices<T extends Pick<Listing, 'title' | 'description' | 'game' | 'sellerName' | 'tags'>>(services: T[], term: string): T[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return services;
  return services.filter(s =>
    `${s.title} ${s.description} ${s.game ?? ''} ${s.sellerName} ${(s.tags ?? []).join(' ')}`.toLowerCase().includes(needle)
  );
}

export { COUNTRY_CODES, CURRENCY_CODES };

/**
 * True when the order is waiting for THIS user to act (accept/decline, start, deliver, or confirm
 * delivered work). Cancelling alone does not count as "waiting for you". Drives the badge on the
 * Orders tab and the notification bell.
 */
export function orderNeedsAction(order: { status: OrderStatus; buyerId: string; sellerId: string }, uid: string): boolean {
  const actor: OrderActor | null = order.sellerId === uid ? 'seller' : order.buyerId === uid ? 'buyer' : null;
  if (!actor) return false;
  return availableOrderActions(order.status, actor).some(next => next !== 'cancelled');
}
