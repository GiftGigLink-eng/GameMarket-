import React from 'react';
import { Home, MessageCircle, ReceiptText, Store, UserRound } from 'lucide-react';
import { useApp } from '../app/AppContext.js';
import { navItemOf, type NavItem, type Route } from '../lib/routes.js';
import { t } from '../lib/i18n.js';
import { Brand } from './art.js';

const ITEMS: { id: NavItem; href: string; icon: React.ComponentType<{ size?: number }>; label: string }[] = [
  { id: 'home', href: '#/home', icon: Home, label: 'nav.home' },
  { id: 'marketplace', href: '#/marketplace', icon: Store, label: 'nav.marketplace' },
  { id: 'orders', href: '#/orders', icon: ReceiptText, label: 'nav.orders' },
  { id: 'messages', href: '#/messages', icon: MessageCircle, label: 'nav.messages' },
  { id: 'account', href: '#/account', icon: UserRound, label: 'nav.account' }
];

export const Nav: React.FC<{ route: Route }> = ({ route }) => {
  const { actionOrders, unreadMessages, user } = useApp();
  const active = navItemOf(route);
  const badge = (id: NavItem) => (id === 'orders' ? actionOrders : id === 'messages' ? unreadMessages : 0);
  const links = (cls?: string) => ITEMS.map(({ id, href, icon: Icon, label }) => {
    const n = user ? badge(id) : 0;
    return (
      <a key={id} href={href} className={`${active === id ? 'active' : ''} ${cls ?? ''}`} aria-current={active === id ? 'page' : undefined}>
        <Icon size={22} />{t(label)}
        {n > 0 && <span className="nav-badge" aria-label={`${n} need attention`}>{n > 9 ? '9+' : n}</span>}
      </a>
    );
  });
  return (
    <>
      <div className="top-nav">
        <a href="#/home" aria-label="GameMarket home"><Brand /></a>
        <nav aria-label="Main">{links()}</nav>
        {!user && <a className="btn btn-primary btn-sm" href="#/auth">{t('common.signIn')}</a>}
      </div>
      <nav className="bottom-nav" aria-label="Main">{links()}</nav>
    </>
  );
};
