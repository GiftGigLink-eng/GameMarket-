/**
 * Canonical GameMarket domain types.
 *
 * This file must stay free of runtime imports so that the pure logic modules
 * (and their tests) can load it without pulling in the Firebase SDK.
 */

/** Firestore timestamps are normalised to epoch milliseconds by the UI helpers. */
export type AppTimestamp = { toMillis(): number } | { seconds: number } | number;

/**
 * UI-level role. Every account can both buy and sell. `admin` is derived from a
 * trusted Firebase Auth custom claim and is only used to show/hide admin UI;
 * Firestore Security Rules are the real authorization boundary.
 */
export type UserRole = 'buyer' | 'seller' | 'admin';

export type ListingCategory =
  | 'coaching'
  | 'graphics_design'
  | 'video_editing'
  | 'tournaments_events'
  | 'community'
  | 'other';

/** `removed` can only be set by an administrator (moderation). */
export type ListingStatus = 'active' | 'paused' | 'removed';

export type OrderStatus =
  | 'requested'
  | 'accepted'
  | 'declined'
  | 'in_progress'
  | 'delivered'
  | 'completed'
  | 'cancelled';

export type OrderActor = 'buyer' | 'seller';

export type ReportTargetType = 'service' | 'user';
export type ReportStatus = 'open' | 'reviewed' | 'actioned' | 'dismissed';

export type ProviderType = 'individual' | 'business';
export type PricingType = 'fixed' | 'starting_at';
export type VerificationRequestStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

/** Client-side view of the signed-in account (email is private and never stored publicly). */
export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: AppTimestamp;
}

/** Document stored in `public_profiles/{uid}`. Contains no private data. */
export interface PublicProfile {
  uid: string;
  displayName: string;
  bio: string;
  skills: string[];
  /** Free-text city/region the member chooses to share. */
  location: string;
  /** ISO 3166-1 alpha-2 country, required before offering services. */
  country: string;
  providerType?: ProviderType;
  /** Trading name, required when `providerType` is `business`. */
  businessName?: string;
  /** Optional allowlisted HTTPS showcase links (YouTube, Twitch, Behance, ArtStation, Dribbble, GitHub, Figma, Vimeo). */
  portfolioLinks?: string[];
  /** When the member accepted the provider policies (required before publishing). */
  policyAcceptedAt?: AppTimestamp;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

/** `provider_verifications/{uid}` — written only by administrators. Presence means "verified". */
export interface ProviderVerification {
  uid: string;
  status: 'verified';
  verifiedBy: string;
  note?: string;
  verifiedAt?: AppTimestamp;
}

/** `verification_requests/{uid}` — a provider asks to be reviewed; an administrator decides. */
export interface VerificationRequest {
  uid: string;
  displayName: string;
  providerType: ProviderType;
  country: string;
  note: string;
  status: VerificationRequestStatus;
  decisionNote?: string;
  decidedBy?: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface Listing {
  id: string;
  sellerId: string;
  sellerName: string;
  /** Provider's country at the time of listing (verified against their profile by the rules). */
  sellerCountry: string;
  title: string;
  description: string;
  category: ListingCategory;
  game: string;
  pricingType: PricingType;
  /** Price in the provider's own currency. GameMarket never converts prices. */
  priceAmount: number;
  /** ISO 4217 currency code. */
  currency: string;
  deliveryDays: number;
  tags: string[];
  /** Up to five short "what is included" lines. */
  highlights: string[];
  status: ListingStatus;
  /** Review aggregates, only ever changed together with a real review (see firestore.rules). */
  ratingCount: number;
  ratingSum: number;
  ratingAvg: number;
  moderationNote?: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface Order {
  id: string;
  serviceId: string;
  serviceTitle: string;
  /** Price snapshot copied from the listing. Informational only, NOT a payment record. */
  priceAmount: number;
  currency: string;
  pricingType: PricingType;
  deliveryDays: number;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  brief: string;
  status: OrderStatus;
  /** Agreed deadline, set by the provider when accepting. Shown in each viewer's time zone. */
  dueAt?: AppTimestamp;
  deliveryNote?: string;
  /** Administrator resolution metadata when an admin cancels/resolves a stuck order. */
  resolutionNote?: string;
  resolvedBy?: string;
  acceptedAt?: AppTimestamp;
  startedAt?: AppTimestamp;
  deliveredAt?: AppTimestamp;
  completedAt?: AppTimestamp;
  declinedAt?: AppTimestamp;
  cancelledAt?: AppTimestamp;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  participantNames: Record<string, string>;
  contextServiceId: string;
  lastMessage: string;
  lastSenderId?: string;
  /** Per-participant "last read" timestamps (each member can only write their own key). */
  readAt?: Record<string, AppTimestamp>;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt?: AppTimestamp;
}

export interface Review {
  id: string;
  orderId: string;
  serviceId: string;
  sellerId: string;
  buyerId: string;
  buyerName: string;
  rating: number;
  comment: string;
  createdAt?: AppTimestamp;
}

export interface Report {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  details: string;
  status: ReportStatus;
  resolution?: string;
  reviewedBy?: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface Restriction {
  uid: string;
  reason: string;
  restrictedBy: string;
  createdAt?: AppTimestamp;
}

/** Append-only record of an administrator decision (`moderation_log/{id}`). */
export interface ModerationLogEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  adminId: string;
  note: string;
  createdAt?: AppTimestamp;
}
