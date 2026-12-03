import { describe, expect, it } from 'vitest';
import {
  ALLOWED_PORTFOLIO_HOSTS, BUYER_TRANSITIONS, CATEGORY_LABELS, DUE_SAFETY_MARGIN_MS, LIMITS, MAX_DUE_DAYS,
  ORDER_STATUSES, ORDER_TRANSITIONS, PROGRESS_STEPS, SELLER_TRANSITIONS, SERVICE_CATEGORIES, STAGE_KEYS,
  applyRating, availableOrderActions, canAdminResolveOrder, canBuyerCancelWhenSellerRestricted,
  canTransitionOrder, clampDueAtForRule, combinedRating, compactCount, conversationDocId,
  defaultDueAt, filterServices, isConversationUnread, isTerminalOrderStatus, isValidPortfolioUrl,
  normalizeHighlights, normalizePortfolioLinks, normalizeSkills,
  normalizeTags, orderGroupOf, orderProgress, providerReadiness, ratingOf, reportDocId, summarizeReviews,
  validateDeliveryNote, validateDueDate, validateMessageText, validateOrderBrief, validateOrderResolution,
  validatePrice, validateProfileDraft, validateProfileUpdate, validateReport, validateRestrictionReason,
  validateReview, validateSafeDueDate, validateServiceDraft,
  validateVerificationNote, orderNeedsAction } from '../src/lib/marketplaceValidation';
import type { OrderActor, OrderStatus } from '../src/types';

const goodService = {
  title: 'Professional gaming service',
  description: 'A complete gaming service description with clear deliverables.',
  category: 'coaching', game: 'Free Fire', deliveryDays: 3,
  pricingType: 'starting_at', priceAmount: 5000, currency: 'NGN', tags: ['gaming'], highlights: ['1-on-1 session']
};

describe('approved categories', () => {
  it('are exactly the six approved identifiers, with a label for each', () => {
    expect([...SERVICE_CATEGORIES].sort()).toEqual(
      ['coaching', 'community', 'graphics_design', 'other', 'tournaments_events', 'video_editing']);
    for (const c of SERVICE_CATEGORIES) expect(CATEGORY_LABELS[c]).toBeTruthy();
  });
  it('contain no account, item, boosting or gambling categories', () => {
    for (const banned of ['accounts', 'game_items', 'boosting', 'wallet', 'betting', 'gambling']) {
      expect(SERVICE_CATEGORIES as string[]).not.toContain(banned);
    }
  });
});

describe('service validation', () => {
  it('accepts each approved category', () => {
    for (const category of SERVICE_CATEGORIES) expect(validateServiceDraft({ ...goodService, category }).isValid).toBe(true);
  });
  it('rejects legacy and unsupported categories', () => {
    expect(validateServiceDraft({ ...goodService, category: 'accounts' }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, category: '' }).isValid).toBe(false);
  });
  it('rejects bad delivery time, oversized tags, short title and over-long game', () => {
    expect(validateServiceDraft({ ...goodService, deliveryDays: 0 }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, deliveryDays: 61 }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, deliveryDays: 2.5 }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, tags: Array.from({ length: 9 }, () => 'tag') }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, tags: ['x'.repeat(25)] }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, title: 'short' }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, game: 'g'.repeat(51) }).isValid).toBe(false);
  });
  it('accepts boundary lengths', () => {
    expect(validateServiceDraft({ ...goodService, title: 'x'.repeat(LIMITS.title.max) }).isValid).toBe(true);
    expect(validateServiceDraft({ ...goodService, title: 'x'.repeat(LIMITS.title.max + 1) }).isValid).toBe(false);
  });
  it('limits highlights to five short lines', () => {
    expect(validateServiceDraft({ ...goodService, highlights: ['a', 'b', 'c', 'd', 'e'] }).isValid).toBe(true);
    expect(validateServiceDraft({ ...goodService, highlights: ['a', 'b', 'c', 'd', 'e', 'f'] }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, highlights: ['x'.repeat(81)] }).isValid).toBe(false);
    expect(validateServiceDraft({ ...goodService, highlights: [' '] }).isValid).toBe(false);
  });
});

describe('prices and currencies', () => {
  const ok = { pricingType: 'fixed', priceAmount: 25, currency: 'USD' };
  it('accepts valid prices in many currencies', () => {
    for (const currency of ['NGN', 'USD', 'EUR', 'GBP', 'INR', 'BRL', 'ZAR', 'KES']) {
      expect(validatePrice({ ...ok, currency }).isValid, currency).toBe(true);
    }
  });
  it('rejects zero, negative, NaN, huge and unsupported-currency prices', () => {
    for (const priceAmount of [0, -5, NaN, Infinity, 1_000_000_001]) expect(validatePrice({ ...ok, priceAmount }).isValid).toBe(false);
    expect(validatePrice({ ...ok, currency: 'BTC' }).isValid).toBe(false);
    expect(validatePrice({ ...ok, currency: '' }).isValid).toBe(false);
    expect(validatePrice({ ...ok, pricingType: 'auction' }).isValid).toBe(false);
  });
  it('respects the decimals each currency allows', () => {
    expect(validatePrice({ ...ok, priceAmount: 19.99 }).isValid).toBe(true);
    expect(validatePrice({ ...ok, priceAmount: 19.999 }).isValid).toBe(false);
    expect(validatePrice({ ...ok, currency: 'JPY', priceAmount: 1500 }).isValid).toBe(true);
    expect(validatePrice({ ...ok, currency: 'JPY', priceAmount: 1500.5 }).isValid).toBe(false);
  });
});

describe('order transitions', () => {
  // Expected permissions, written out independently of the implementation tables.
  const expected: Record<OrderActor, Partial<Record<OrderStatus, OrderStatus[]>>> = {
    seller: {
      requested: ['accepted', 'declined', 'cancelled'],
      accepted: ['in_progress', 'cancelled'],
      in_progress: ['delivered', 'cancelled']
    },
    buyer: { requested: ['cancelled'], delivered: ['completed'] }
  };

  it('matches the documented permission matrix for every status pair and actor', () => {
    for (const actor of ['seller', 'buyer'] as OrderActor[]) {
      for (const from of ORDER_STATUSES) {
        for (const to of ORDER_STATUSES) {
          const allowed = expected[actor][from]?.includes(to) ?? false;
          expect(canTransitionOrder(from, to, actor), `${actor}: ${from} -> ${to}`).toBe(allowed);
        }
      }
    }
  });
  it('lets only the provider accept, decline, start and deliver', () => {
    expect(canTransitionOrder('requested', 'accepted', 'buyer')).toBe(false);
    expect(canTransitionOrder('requested', 'declined', 'buyer')).toBe(false);
    expect(canTransitionOrder('accepted', 'in_progress', 'buyer')).toBe(false);
    expect(canTransitionOrder('in_progress', 'delivered', 'buyer')).toBe(false);
  });
  it('lets only the buyer confirm completion', () => {
    expect(canTransitionOrder('delivered', 'completed', 'buyer')).toBe(true);
    expect(canTransitionOrder('delivered', 'completed', 'seller')).toBe(false);
  });
  it('does not allow skipping steps or reopening terminal orders', () => {
    expect(canTransitionOrder('requested', 'in_progress', 'seller')).toBe(false);
    expect(canTransitionOrder('accepted', 'delivered', 'seller')).toBe(false);
    expect(canTransitionOrder('in_progress', 'completed', 'buyer')).toBe(false);
    for (const status of ['declined', 'completed', 'cancelled'] as OrderStatus[]) {
      expect(isTerminalOrderStatus(status)).toBe(true);
      for (const next of ORDER_STATUSES) {
        expect(canTransitionOrder(status, next, 'seller')).toBe(false);
        expect(canTransitionOrder(status, next, 'buyer')).toBe(false);
      }
    }
  });
  it('reports available actions and the combined table', () => {
    expect(availableOrderActions('requested', 'seller')).toEqual(['accepted', 'declined', 'cancelled']);
    expect(availableOrderActions('requested', 'buyer')).toEqual(['cancelled']);
    expect(availableOrderActions('accepted', 'buyer')).toEqual([]);
    expect(availableOrderActions('in_progress', 'buyer')).toEqual([]);
    expect(availableOrderActions('delivered', 'buyer')).toEqual(['completed']);
    expect(availableOrderActions('delivered', 'seller')).toEqual([]);
    expect(ORDER_TRANSITIONS.delivered).toEqual(['completed']);
    expect(SELLER_TRANSITIONS.requested).toContain('accepted');
    expect(BUYER_TRANSITIONS.requested).toEqual(['cancelled']);
  });
  it('unlocks buyer cancellation when the provider is restricted while preserving completion confirmation', () => {
    expect(availableOrderActions('requested', 'buyer', { sellerRestricted: true })).toEqual(['cancelled']);
    expect(availableOrderActions('accepted', 'buyer', { sellerRestricted: true })).toEqual(['cancelled']);
    expect(availableOrderActions('in_progress', 'buyer', { sellerRestricted: true })).toEqual(['cancelled']);
    expect(availableOrderActions('delivered', 'buyer', { sellerRestricted: true })).toEqual(['completed', 'cancelled']);
    expect(canTransitionOrder('accepted', 'cancelled', 'buyer', { sellerRestricted: true })).toBe(true);
    expect(canTransitionOrder('in_progress', 'cancelled', 'buyer', { sellerRestricted: true })).toBe(true);
    expect(canTransitionOrder('delivered', 'cancelled', 'buyer', { sellerRestricted: true })).toBe(true);
    expect(canTransitionOrder('delivered', 'completed', 'buyer', { sellerRestricted: true })).toBe(true);
    expect(canTransitionOrder('accepted', 'cancelled', 'buyer', { sellerRestricted: false })).toBe(false);
    expect(canTransitionOrder('in_progress', 'cancelled', 'buyer', { sellerRestricted: false })).toBe(false);
    for (const s of ['completed', 'declined', 'cancelled'] as OrderStatus[]) {
      expect(availableOrderActions(s, 'buyer', { sellerRestricted: true })).toEqual([]);
      expect(canTransitionOrder(s, 'cancelled', 'buyer', { sellerRestricted: true })).toBe(false);
    }
  });
  it('records a timestamp key for every status after "requested"', () => {
    for (const status of ORDER_STATUSES) {
      if (status === 'requested') expect(STAGE_KEYS[status]).toBeUndefined(); else expect(STAGE_KEYS[status]).toBeTruthy();
    }
  });
});

describe('order progress and grouping', () => {
  it('marks the current step and the finished ones', () => {
    const p = orderProgress('in_progress');
    expect(p.terminal).toBeNull();
    expect(p.steps.map(s => s.done)).toEqual([true, true, false, false, false]);
    expect(p.steps.find(s => s.current)?.status).toBe('in_progress');
  });
  it('marks every step done when completed', () => {
    const p = orderProgress('completed');
    expect(p.steps.every(s => s.done)).toBe(true);
    expect(p.steps.some(s => s.current)).toBe(false);
  });
  it('stops declined and cancelled orders at the start', () => {
    expect(orderProgress('declined').terminal).toBe('declined');
    expect(orderProgress('cancelled').terminal).toBe('cancelled');
    expect(orderProgress('cancelled').steps.filter(s => s.done)).toHaveLength(1);
    expect(PROGRESS_STEPS).toHaveLength(5);
  });
  it('groups statuses into the Orders tabs', () => {
    expect(orderGroupOf('requested')).toBe('ongoing');
    expect(orderGroupOf('in_progress')).toBe('ongoing');
    expect(orderGroupOf('delivered')).toBe('ongoing');
    expect(orderGroupOf('completed')).toBe('completed');
    expect(orderGroupOf('declined')).toBe('cancelled');
    expect(orderGroupOf('cancelled')).toBe('cancelled');
  });
});

describe('deadlines', () => {
  const now = Date.UTC(2026, 11, 1, 10, 30, 0);
  it('suggests a deadline on a whole hour deliveryDays from now', () => {
    const due = defaultDueAt(3, now);
    expect(due % 3_600_000).toBe(0);
    expect(due).toBeGreaterThan(now + 3 * 86_400_000 - 1);
    expect(due).toBeLessThan(now + 3 * 86_400_000 + 3_600_000);
  });
  it('accepts a future deadline up to 90 days ahead only', () => {
    expect(validateDueDate(now + 86_400_000, now).isValid).toBe(true);
    expect(validateDueDate(now - 1, now).isValid).toBe(false);
    expect(validateDueDate(now, now).isValid).toBe(false);
    expect(validateDueDate(now + MAX_DUE_DAYS * 86_400_000, now).isValid).toBe(true);
    expect(validateDueDate(now + MAX_DUE_DAYS * 86_400_000 + 1, now).isValid).toBe(false);
    expect(validateDueDate(NaN, now).isValid).toBe(false);
  });
  it('clamps and validates deadlines with a clock-skew safety buffer', () => {
    const maxSafe = now + MAX_DUE_DAYS * 86_400_000 - DUE_SAFETY_MARGIN_MS;
    expect(clampDueAtForRule(now + 1000, now)).toBe(now + 60_000);
    expect(clampDueAtForRule(now + 120 * 86_400_000, now)).toBe(maxSafe);
    expect(defaultDueAt(90, now)).toBe(maxSafe);
    expect(validateSafeDueDate(now + 30_000, now).isValid).toBe(false);
    expect(validateSafeDueDate(now + MAX_DUE_DAYS * 86_400_000 - 10_000, now).isValid).toBe(false);
    expect(validateSafeDueDate(maxSafe, now).isValid).toBe(true);
  });
});

describe('provider onboarding and trust', () => {
  it('requires country, provider type and policy acceptance (and a business name for businesses)', () => {
    expect(providerReadiness(null).ready).toBe(false);
    expect(providerReadiness({}).missing).toEqual(['country', 'provider type', 'policy acceptance']);
    expect(providerReadiness({ country: 'NG', providerType: 'individual', policyAcceptedAt: 1 }).ready).toBe(true);
    expect(providerReadiness({ country: 'NG', providerType: 'business', policyAcceptedAt: 1 }).missing).toEqual(['business name']);
    expect(providerReadiness({ country: 'NG', providerType: 'business', businessName: 'Pixel Studio', policyAcceptedAt: 1 }).ready).toBe(true);
    expect(providerReadiness({ country: 'ZZ', providerType: 'individual', policyAcceptedAt: 1 }).ready).toBe(false);
    expect(providerReadiness({ country: 'NG', providerType: 'agency', policyAcceptedAt: 1 }).ready).toBe(false);
  });
  it('validates profiles including country and provider type', () => {
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', skills: ['coaching'], location: 'Lagos', country: 'NG', providerType: 'individual' }).isValid).toBe(true);
    expect(validateProfileDraft({ displayName: 'A', bio: '' }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: 'x'.repeat(301) }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', location: 'x'.repeat(51) }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', skills: Array.from({ length: 9 }, (_, i) => `s${i}`) }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', country: 'XX' }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', providerType: 'agency' }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', providerType: 'business' }).isValid).toBe(false);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', providerType: 'business', businessName: 'Pixel Studio' }).isValid).toBe(true);
  });
  it('requires a meaningful verification request note', () => {
    expect(validateVerificationNote('too short').isValid).toBe(false);
    expect(validateVerificationNote('Registered studio with five years of esports branding work. portfolio: example.com').isValid).toBe(true);
    expect(validateVerificationNote('x'.repeat(501)).isValid).toBe(false);
  });
  it('prevents clearing required onboarding fields on profile updates', () => {
    const existing = { country: 'NG', providerType: 'individual', policyAcceptedAt: 1 };
    expect(validateProfileUpdate({ displayName: 'Ada', bio: '', country: '', providerType: 'individual' }, existing).isValid).toBe(false);
    expect(validateProfileUpdate({ displayName: 'Ada', bio: '', country: 'NG', providerType: '' }, existing).isValid).toBe(false);
    expect(validateProfileUpdate({ displayName: 'Ada', bio: '', country: '', providerType: '' }, {}, true).isValid).toBe(false);
    expect(validateProfileUpdate({ displayName: 'Ada', bio: '', country: 'KE', providerType: 'business', businessName: 'Kazi Co' }, existing).isValid).toBe(true);
  });
  it('validates and normalizes allowlisted HTTPS portfolio links', () => {
    expect(ALLOWED_PORTFOLIO_HOSTS.length).toBeGreaterThan(10);
    expect(isValidPortfolioUrl('https://www.youtube.com/@ada')).toBe(true);
    expect(isValidPortfolioUrl('https://artstation.com/ada_studio')).toBe(true);
    expect(isValidPortfolioUrl('http://youtube.com/@ada')).toBe(false);
    expect(isValidPortfolioUrl('https://youtube.com@evil.example/ada')).toBe(false);
    expect(isValidPortfolioUrl('https://evil.example/portfolio')).toBe(false);
    expect(isValidPortfolioUrl('javascript:alert(1)')).toBe(false);
    expect(normalizePortfolioLinks('https://youtu.be/abc123\nhttps://youtu.be/abc123\nhttps://behance.net/a\nhttps://dribbble.com/b\nhttps://github.com/c\nhttps://figma.com/@d')).toHaveLength(4);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', portfolioLinks: ['https://github.com/ada'] }).isValid).toBe(true);
    expect(validateProfileDraft({ displayName: 'Ada', bio: '', portfolioLinks: ['https://untrusted.example/ada'] }).isValid).toBe(false);
  });
});

describe('order, message, delivery, review and report validation', () => {
  it('validates order briefs', () => {
    expect(validateOrderBrief('too short').isValid).toBe(false);
    expect(validateOrderBrief('I need a logo for my esports team please').isValid).toBe(true);
    expect(validateOrderBrief('x'.repeat(1201)).isValid).toBe(false);
  });
  it('requires a delivery note', () => {
    expect(validateDeliveryNote('').isValid).toBe(false);
    expect(validateDeliveryNote('   ').isValid).toBe(false);
    expect(validateDeliveryNote('Download link: https://example.com/file').isValid).toBe(true);
    expect(validateDeliveryNote('x'.repeat(1001)).isValid).toBe(false);
  });
  it('validates messages', () => {
    expect(validateMessageText('').isValid).toBe(false);
    expect(validateMessageText('hello').isValid).toBe(true);
    expect(validateMessageText('x'.repeat(2001)).isValid).toBe(false);
  });
  it('validates reviews', () => {
    expect(validateReview(5, 'Great work, fast delivery').isValid).toBe(true);
    for (const bad of [0, 6, 3.5, NaN]) expect(validateReview(bad, 'Great work, fast delivery').isValid).toBe(false);
    expect(validateReview(5, 'ok').isValid).toBe(false);
    expect(validateReview(5, 'x'.repeat(601)).isValid).toBe(false);
  });
  it('validates reports', () => {
    expect(validateReport('service', 'abc123', 'Scam', '').isValid).toBe(true);
    expect(validateReport('user', 'u1', 'Abusive messages', 'details', 'u2').isValid).toBe(true);
    expect(validateReport('user', 'u1', 'Abusive', '', 'u1').isValid).toBe(false);
    expect(validateReport('message', 'abc', 'Scam', '').isValid).toBe(false);
    expect(validateReport('service', 'a/b', 'Scam', '').isValid).toBe(false);
    expect(validateReport('service', '', 'Scam', '').isValid).toBe(false);
    expect(validateReport('service', 'abc', 'xx', '').isValid).toBe(false);
    expect(validateReport('service', 'abc', 'Scam', 'x'.repeat(1001)).isValid).toBe(false);
  });
  it('validates restriction reasons and admin order resolution notes', () => {
    expect(validateRestrictionReason('ab').isValid).toBe(false);
    expect(validateRestrictionReason('Repeated scam listings').isValid).toBe(true);
    expect(validateOrderResolution('no').isValid).toBe(false);
    expect(validateOrderResolution('x'.repeat(501)).isValid).toBe(false);
    expect(validateOrderResolution('Provider account restricted; cancelled unresolved order.').isValid).toBe(true);
  });
  it('allows restricted-provider cancellation and admin resolution only on non-terminal orders', () => {
    for (const s of ['requested', 'accepted', 'in_progress', 'delivered'] as OrderStatus[]) {
      expect(canAdminResolveOrder(s), s).toBe(true);
      expect(canBuyerCancelWhenSellerRestricted(s), s).toBe(true);
    }
    for (const s of ['completed', 'declined', 'cancelled'] as OrderStatus[]) {
      expect(canAdminResolveOrder(s), s).toBe(false);
      expect(canBuyerCancelWhenSellerRestricted(s), s).toBe(false);
    }
  });
});

describe('deterministic document IDs (must match firestore.rules)', () => {
  it('builds the same conversation ID regardless of who starts it, smaller UID first', () => {
    expect(conversationDocId('bob', 'alice', 'svc1')).toBe('alice_bob_svc1');
    expect(conversationDocId('alice', 'bob', 'svc1')).toBe('alice_bob_svc1');
  });
  it('builds one report ID per reporter, target type and target', () => {
    expect(reportDocId('u1', 'service', 's9')).toBe('u1_service_s9');
    expect(reportDocId('u1', 'user', 'u2')).toBe('u1_user_u2');
  });
});

describe('ratings only come from real review counts', () => {
  it('increments the stored aggregate by exactly one review', () => {
    const first = applyRating({}, 5);
    expect(first).toEqual({ ratingCount: 1, ratingSum: 5, ratingAvg: 5 });
    const second = applyRating(first, 4);
    expect(second.ratingCount).toBe(2);
    expect(second.ratingSum).toBe(9);
    expect(second.ratingAvg).toBeCloseTo(4.5, 6);
    // the invariant the rules check: avg * count equals sum
    expect(Math.abs(second.ratingAvg * second.ratingCount - second.ratingSum)).toBeLessThan(0.001);
    const third = applyRating(second, 4);
    expect(Math.abs(third.ratingAvg * third.ratingCount - third.ratingSum)).toBeLessThan(0.001);
  });
  it('shows no rating for an unreviewed listing instead of inventing one', () => {
    expect(ratingOf({})).toEqual({ count: 0, average: null });
    expect(ratingOf({ ratingCount: 0, ratingSum: 0 })).toEqual({ count: 0, average: null });
    expect(ratingOf({ ratingCount: 3, ratingSum: 14 })).toEqual({ count: 3, average: 4.7 });
  });
  it('combines listings by review count, not by simple average', () => {
    expect(combinedRating([])).toEqual({ count: 0, average: null });
    expect(combinedRating([{ ratingCount: 1, ratingSum: 5 }, { ratingCount: 3, ratingSum: 9 }])).toEqual({ count: 4, average: 3.5 });
    expect(combinedRating([{}, { ratingCount: 2, ratingSum: 8 }])).toEqual({ count: 2, average: 4 });
  });
  it('summarises only valid loaded ratings', () => {
    expect(summarizeReviews([])).toEqual({ count: 0, average: null });
    expect(summarizeReviews([{ rating: 5 }, { rating: 4 }, { rating: 4 }])).toEqual({ count: 3, average: 4.3 });
    expect(summarizeReviews([{ rating: 9 }, { rating: 5 }])).toEqual({ count: 1, average: 5 });
  });
  it('compacts big counts', () => {
    expect(compactCount(12)).toBe('12');
    expect(compactCount(1200)).toBe('1.2k');
  });
});

describe('unread conversations', () => {
  const base = { lastSenderId: 'alice', updatedAt: 2000 };
  it('is unread when the other person wrote after my last read', () => {
    expect(isConversationUnread({ ...base, readAt: { bob: 1000 } }, 'bob')).toBe(true);
    expect(isConversationUnread({ ...base }, 'bob')).toBe(true);
  });
  it('is read once I opened it after the last message', () => {
    expect(isConversationUnread({ ...base, readAt: { bob: 2000 } }, 'bob')).toBe(false);
    expect(isConversationUnread({ ...base, readAt: { bob: 3000 } }, 'bob')).toBe(false);
  });
  it('never counts my own message or an empty conversation as unread', () => {
    expect(isConversationUnread({ lastSenderId: 'bob', updatedAt: 2000 }, 'bob')).toBe(false);
    expect(isConversationUnread({ updatedAt: 2000 }, 'bob')).toBe(false);
  });
});

describe('list helpers', () => {
  it('normalises tags, skills and highlights', () => {
    expect(normalizeTags(' logo, Logo ,, esports ')).toEqual(['logo', 'esports']);
    expect(normalizeTags(Array.from({ length: 12 }, (_, i) => `t${i}`))).toHaveLength(8);
    expect(normalizeTags(['x'.repeat(40)])[0]).toHaveLength(24);
    expect(normalizeSkills('a, b, c')).toEqual(['a', 'b', 'c']);
    expect(normalizeHighlights('One\n\nTwo\none\nThree, with comma')).toEqual(['One', 'Two', 'Three, with comma']);
    expect(normalizeHighlights('1\n2\n3\n4\n5\n6')).toHaveLength(5);
  });
  it('filters listings by title, description, game, seller and tags', () => {
    const list = [
      { title: 'Esports logo design', description: 'Clean logos', game: 'Valorant', sellerName: 'Ada', tags: ['branding'] },
      { title: 'Aim coaching', description: 'Improve aim', game: 'CS2', sellerName: 'Bola', tags: ['fps'] }
    ];
    expect(filterServices(list, '')).toHaveLength(2);
    expect(filterServices(list, 'LOGO')).toHaveLength(1);
    expect(filterServices(list, 'cs2')[0].sellerName).toBe('Bola');
    expect(filterServices(list, 'ada')).toHaveLength(1);
    expect(filterServices(list, 'branding')).toHaveLength(1);
    expect(filterServices(list, 'nothing')).toHaveLength(0);
  });
});

describe('orderNeedsAction', () => {
  const o = (status: any) => ({ status, buyerId: 'b', sellerId: 's' });
  it('flags orders that wait for the provider', () => {
    expect(orderNeedsAction(o('requested'), 's')).toBe(true);
    expect(orderNeedsAction(o('accepted'), 's')).toBe(true);
    expect(orderNeedsAction(o('in_progress'), 's')).toBe(true);
    expect(orderNeedsAction(o('delivered'), 's')).toBe(false);
  });
  it('flags delivered work for the buyer only', () => {
    expect(orderNeedsAction(o('delivered'), 'b')).toBe(true);
    expect(orderNeedsAction(o('requested'), 'b')).toBe(false);
    expect(orderNeedsAction(o('accepted'), 'b')).toBe(false);
  });
  it('ignores terminal orders and strangers', () => {
    for (const s of ['completed', 'declined', 'cancelled']) { expect(orderNeedsAction(o(s), 's')).toBe(false); expect(orderNeedsAction(o(s), 'b')).toBe(false); }
    expect(orderNeedsAction(o('requested'), 'x')).toBe(false);
  });
});
