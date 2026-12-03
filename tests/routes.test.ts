import { describe, expect, it } from 'vitest';
import { PROTECTED, marketplaceHref, navItemOf, parseRoute, serviceHref, shareUrl } from '../src/lib/routes';

describe('hash routes', () => {
  it('parses the main screens', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/welcome')).toEqual({ name: 'welcome' });
    expect(parseRoute('#/auth/register')).toEqual({ name: 'auth', mode: 'register' });
    expect(parseRoute('#/auth')).toEqual({ name: 'auth', mode: 'signin' });
    expect(parseRoute('#/service/abc')).toEqual({ name: 'service', id: 'abc' });
    expect(parseRoute('#/provider/u1')).toEqual({ name: 'provider', uid: 'u1' });
    expect(parseRoute('#/orders/o1')).toEqual({ name: 'order', id: 'o1' });
    expect(parseRoute('#/orders?tab=ongoing')).toEqual({ name: 'orders', tab: 'ongoing' });
    expect(parseRoute('#/messages/a_b_c')).toEqual({ name: 'conversation', id: 'a_b_c' });
    expect(parseRoute('#/studio/new')).toEqual({ name: 'studio-new' });
    expect(parseRoute('#/studio/edit/s1')).toEqual({ name: 'studio-edit', id: 's1' });
    expect(parseRoute('#/studio/edit')).toEqual({ name: 'studio' });
    expect(parseRoute('#/nonsense')).toEqual({ name: 'home' });
  });
  it('reads marketplace filters', () => {
    expect(parseRoute('#/marketplace?cat=coaching&country=NG&sort=top_rated&q=aim%20lab'))
      .toEqual({ name: 'marketplace', category: 'coaching', country: 'NG', sort: 'top_rated', q: 'aim lab' });
    expect(parseRoute('#/marketplace')).toEqual({ name: 'marketplace', category: 'all', country: '', sort: 'newest', q: '' });
  });
  it('round-trips marketplace links', () => {
    const href = marketplaceHref({ category: 'video_editing', country: 'GB', q: 'intro' });
    expect(parseRoute(href)).toEqual({ name: 'marketplace', category: 'video_editing', country: 'GB', sort: 'newest', q: 'intro' });
    expect(marketplaceHref()).toBe('#/marketplace');
  });
  it('rejects ids that could escape a collection path', () => {
    expect(parseRoute('#/service/a%2Fb')).toEqual({ name: 'marketplace', category: 'all', country: '', sort: 'newest', q: '' });
    expect(parseRoute('#/provider/a%2Fb')).toEqual({ name: 'home' });
  });
  it('maps routes to the five navigation items', () => {
    expect(navItemOf(parseRoute('#/service/x'))).toBe('marketplace');
    expect(navItemOf(parseRoute('#/orders/x'))).toBe('orders');
    expect(navItemOf(parseRoute('#/messages/x'))).toBe('messages');
    expect(navItemOf(parseRoute('#/studio'))).toBe('account');
    expect(navItemOf(parseRoute('#/settings'))).toBe('account');
    expect(navItemOf(parseRoute('#/welcome'))).toBeNull();
  });
  it('lists account screens as protected and discovery as public', () => {
    expect(PROTECTED).toContain('orders');
    expect(PROTECTED).toContain('admin');
    expect(PROTECTED).not.toContain('marketplace');
    expect(PROTECTED).not.toContain('service');
  });
  it('builds share links', () => {
    expect(serviceHref('a b')).toBe('#/service/a%20b');
    expect(shareUrl('s1', 'https://x.app/index.html#/home')).toBe('https://x.app/index.html#/service/s1');
  });
});
