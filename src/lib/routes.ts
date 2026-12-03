/**
 * Hash routes (`#/service/abc?x=1`). Hash routing needs no server rewrites, so the app works on
 * Firebase Hosting, AI Studio previews and plain static hosts alike. Pure functions: no DOM access.
 */
export type Route =
  | { name: 'welcome' } | { name: 'auth'; mode: 'signin' | 'register' }
  | { name: 'home' }
  | { name: 'marketplace'; category: string; country: string; sort: string; q: string }
  | { name: 'service'; id: string } | { name: 'provider'; uid: string }
  | { name: 'orders'; tab: string } | { name: 'order'; id: string }
  | { name: 'messages' } | { name: 'conversation'; id: string }
  | { name: 'account' } | { name: 'listings' } | { name: 'reviews' }
  | { name: 'studio' } | { name: 'studio-new' } | { name: 'studio-edit'; id: string }
  | { name: 'settings' } | { name: 'help' } | { name: 'about' } | { name: 'admin' };

export type RouteName = Route['name'];

/** Screens that need a signed-in account. */
export const PROTECTED: RouteName[] = ['orders', 'order', 'messages', 'conversation', 'account', 'listings', 'reviews', 'studio', 'studio-new', 'studio-edit', 'admin'];

/** Which bottom-navigation item a route belongs to. */
export type NavItem = 'home' | 'marketplace' | 'orders' | 'messages' | 'account';
export function navItemOf(route: Route): NavItem | null {
  switch (route.name) {
    case 'home': return 'home';
    case 'marketplace': case 'service': case 'provider': return 'marketplace';
    case 'orders': case 'order': return 'orders';
    case 'messages': case 'conversation': return 'messages';
    case 'account': case 'listings': case 'reviews': case 'studio': case 'studio-new': case 'studio-edit': case 'settings': case 'help': case 'about': case 'admin': return 'account';
    default: return null;
  }
}

const seg = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
// Firestore document IDs never contain '/'; anything else is not a valid target.
const id = (s: string | undefined) => { const v = s ? seg(s) : ''; return v && !v.includes('/') ? v : ''; };

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(queryPart);
  const [a, b, c] = parts;
  switch (a) {
    case undefined: return { name: 'home' };
    case 'welcome': return { name: 'welcome' };
    case 'auth': return { name: 'auth', mode: b === 'register' ? 'register' : 'signin' };
    case 'home': return { name: 'home' };
    case 'marketplace': return { name: 'marketplace', category: params.get('cat') ?? 'all', country: params.get('country') ?? '', sort: params.get('sort') === 'top_rated' ? 'top_rated' : 'newest', q: params.get('q') ?? '' };
    case 'service': return id(b) ? { name: 'service', id: id(b) } : { name: 'marketplace', category: 'all', country: '', sort: 'newest', q: '' };
    case 'provider': return id(b) ? { name: 'provider', uid: id(b) } : { name: 'home' };
    case 'orders': return b ? (id(b) ? { name: 'order', id: id(b) } : { name: 'orders', tab: 'all' }) : { name: 'orders', tab: params.get('tab') ?? 'all' };
    case 'messages': return b ? (id(b) ? { name: 'conversation', id: id(b) } : { name: 'messages' }) : { name: 'messages' };
    case 'account': return { name: 'account' };
    case 'listings': return { name: 'listings' };
    case 'reviews': return { name: 'reviews' };
    case 'studio':
      if (b === 'new') return { name: 'studio-new' };
      if (b === 'edit' && id(c)) return { name: 'studio-edit', id: id(c) };
      return { name: 'studio' };
    case 'settings': return { name: 'settings' };
    case 'help': return { name: 'help' };
    case 'about': return { name: 'about' };
    case 'admin': return { name: 'admin' };
    default: return { name: 'home' };
  }
}

export function marketplaceHref(opts: { category?: string; country?: string; sort?: string; q?: string } = {}): string {
  const p = new URLSearchParams();
  if (opts.category && opts.category !== 'all') p.set('cat', opts.category);
  if (opts.country) p.set('country', opts.country);
  if (opts.sort && opts.sort !== 'newest') p.set('sort', opts.sort);
  if (opts.q) p.set('q', opts.q);
  const qs = p.toString();
  return `#/marketplace${qs ? `?${qs}` : ''}`;
}

export const serviceHref = (id: string) => `#/service/${encodeURIComponent(id)}`;
export const providerHref = (uid: string) => `#/provider/${encodeURIComponent(uid)}`;
export const orderHref = (id: string) => `#/orders/${encodeURIComponent(id)}`;
export const conversationHref = (id: string) => `#/messages/${encodeURIComponent(id)}`;

/** Absolute shareable link to a listing (used by the Share button). */
export function shareUrl(serviceId: string, base: string): string {
  return `${base.split('#')[0]}${serviceHref(serviceId)}`;
}
