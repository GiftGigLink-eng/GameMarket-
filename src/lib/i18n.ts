/**
 * Language-ready text layer.
 *
 * - Every catalogue is a flat `key -> text` map; `en` is the source of truth and the fallback.
 * - To add a language: create a catalogue with the same keys, register it in `CATALOGUES`, and it
 *   appears in Settings automatically. Missing keys fall back to English.
 * - Navigation, welcome, home, status and common-action text uses `t()` today; longer form and
 *   help copy is still English-only (see README "Known limitations").
 */
import { readStored, writeStored } from './storage.js';

export type Catalogue = Record<string, string>;

export const en: Catalogue = {
  'app.name': 'GameMarket',
  'app.tagline': 'Buy. Sell. Level Up.',
  'app.pitch': 'Your trusted marketplace for gaming services',

  'nav.home': 'Home',
  'nav.marketplace': 'Marketplace',
  'nav.orders': 'Orders',
  'nav.messages': 'Messages',
  'nav.account': 'Account',

  'welcome.getStarted': 'Get Started',
  'welcome.signIn': 'Sign In',
  'welcome.browse': 'Browse as a guest',

  'home.heroTitle': 'Get the Best Gaming Services',
  'home.heroBody': 'From skilled professionals and trusted creators.',
  'home.explore': 'Explore Now',
  'home.search': 'Search for services...',
  'home.popular': 'Popular Categories',
  'home.topRated': 'Top Rated Services',
  'home.topProviders': 'Top Rated Providers',
  'home.newest': 'Newest Services',
  'common.seeAll': 'See all',
  'common.back': 'Back',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.confirm': 'Confirm',
  'common.retry': 'Retry',
  'common.loading': 'Loading…',
  'common.viewDetails': 'View Details',
  'common.viewProfile': 'View Profile',
  'common.signOut': 'Sign Out',
  'common.signIn': 'Sign in',
  'common.noReviews': 'No reviews yet',

  'cat.all': 'All',
  'cat.coaching': 'Coaching',
  'cat.graphics_design': 'Designs',
  'cat.video_editing': 'Editing',
  'cat.tournaments_events': 'Events',
  'cat.community': 'Community',
  'cat.other': 'Other',
  'cat.long.coaching': 'Coaching',
  'cat.long.graphics_design': 'Graphics & design',
  'cat.long.video_editing': 'Video editing',
  'cat.long.tournaments_events': 'Tournaments & events',
  'cat.long.community': 'Community',
  'cat.long.other': 'Other',

  'market.title': 'Marketplace',
  'market.empty': 'No services to show yet',
  'market.emptyHint': 'Try another category or country. New provider listings will appear here.',
  'market.loadMore': 'Load more services',
  'market.sortNewest': 'Newest',
  'market.sortTop': 'Top rated',
  'market.anyCountry': 'Any country',

  'service.title': 'Service Details',
  'service.request': 'Request service',
  'service.message': 'Message provider',
  'service.report': 'Report this service',
  'service.seller': 'Seller',
  'service.included': "What's included",
  'service.delivery': 'Delivery',
  'service.reviews': 'Reviews',

  'orders.title': 'My Orders',
  'orders.all': 'All',
  'orders.ongoing': 'Ongoing',
  'orders.completed': 'Completed',
  'orders.cancelled': 'Cancelled',
  'orders.empty': 'No orders yet',

  'status.requested': 'Requested',
  'status.accepted': 'Accepted',
  'status.in_progress': 'In progress',
  'status.delivered': 'Delivered',
  'status.completed': 'Completed',
  'status.declined': 'Declined',
  'status.cancelled': 'Cancelled',
  'status.active': 'Active',
  'status.paused': 'Paused',
  'status.removed': 'Removed',

  'messages.title': 'Messages',
  'messages.empty': 'No conversations yet. Open a service and contact its provider.',

  'account.title': 'Account',
  'account.orders': 'My Orders',
  'account.listings': 'My Listings',
  'account.studio': 'Seller Studio',
  'account.reviews': 'Reviews received',
  'account.settings': 'Settings',
  'account.help': 'Help & Support',
  'account.about': 'About GameMarket',
  'account.admin': 'Moderation',
  'account.verified': 'Verified Provider',

  'notice.noPayments': 'GameMarket does not process payments in this version. An order is a request record, not proof of payment.'
};

export const CATALOGUES: Record<string, Catalogue> = { en };

export const LANGUAGES: { code: string; label: string }[] = [{ code: 'en', label: 'English' }];

const LANG_KEY = 'gm_language';
let active = 'en';

export function getLanguage(): string {
  const saved = readStored(LANG_KEY);
  if (saved && CATALOGUES[saved]) active = saved;
  return active;
}

export function setLanguage(code: string) {
  if (!CATALOGUES[code]) return;
  active = code;
  writeStored(LANG_KEY, code);
}

/** Looks up `key`, falls back to English, then to the key itself. `{name}` placeholders are filled from `params`. */
export function t(key: string, params?: Record<string, string | number>): string {
  const raw = CATALOGUES[active]?.[key] ?? en[key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => (name in params ? String(params[name]) : `{${name}}`));
}

/** Every key a translation must provide. */
export function missingKeys(catalogue: Catalogue): string[] {
  return Object.keys(en).filter(key => !(key in catalogue));
}

getLanguage();
