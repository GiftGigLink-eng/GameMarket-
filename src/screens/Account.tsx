import React, { useEffect, useState } from 'react';
import { BadgeCheck, BookOpen, ChevronRight, HelpCircle, Info, LogOut, Package, ReceiptText, Settings, ShieldAlert, Star, Store } from 'lucide-react';
import { describeError, listReviewsForSeller } from '../lib/marketplaceService.js';
import { summarizeReviews } from '../lib/marketplaceValidation.js';
import { countryFlag, countryName, formatDate } from '../lib/international.js';
import { t } from '../lib/i18n.js';
import { Avatar, EmptyState, ErrorBox, ScreenHeader, Skeletons, VerifiedBadge } from '../components/ui.js';
import { useApp } from '../app/AppContext.js';
import type { Review } from '../types.js';

export const AccountScreen: React.FC = () => {
  const { user, profile, verified, isAdmin, restriction, signOutUser, orders, actionOrders } = useApp();
  const name = profile?.displayName ?? user?.displayName ?? 'Member';
  const row = (href: string, Icon: React.ComponentType<{ className?: string }>, label: string, extra?: React.ReactNode) => (
    <a href={href}><Icon className="ico" />{label}{extra}<ChevronRight className="chev" /></a>
  );
  return (
    <div className="page">
      <div className="stack">
        <ScreenHeader big title={t('account.title')} right={<a className="icon-btn" href="#/settings" aria-label={t('account.settings')}><Settings size={22} /></a>} />
        <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <Avatar name={name} size="lg" />
          <h2 className="screen-title">{name}</h2>
          <span className="muted small">{user?.email}</span>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            {verified ? <VerifiedBadge /> : <span className="pill">Not verified</span>}
            {profile?.country && <span className="pill">{countryFlag(profile.country)} {countryName(profile.country)}</span>}
            {profile?.providerType && <span className="pill">{profile.providerType === 'business' ? 'Business' : 'Individual'}</span>}
          </div>
        </div>
        {restriction && <div className="error" role="alert"><ShieldAlert size={16} style={{ display: 'inline', marginRight: 6 }} />Your account is restricted: {restriction.reason}. You can still browse and read your orders, but cannot publish, order or message.</div>}
        <nav className="menu" aria-label="Account">
          {row('#/orders', ReceiptText, t('account.orders'), actionOrders > 0 ? <span className="pill warn" style={{ marginLeft: 'auto' }}>{actionOrders} need you</span> : orders.items.length ? <span className="faint small" style={{ marginLeft: 'auto' }}>{orders.items.length}</span> : null)}
          {row('#/listings', Package, t('account.listings'))}
          {row('#/studio', Store, t('account.studio'))}
          {row('#/reviews', Star, t('account.reviews'))}
          {isAdmin && row('#/admin', BadgeCheck, t('account.admin'))}
          {row('#/settings', Settings, t('account.settings'))}
          {row('#/help', HelpCircle, t('account.help'))}
          {row('#/about', Info, t('account.about'))}
        </nav>
        <button className="btn btn-ghost btn-block" onClick={() => void signOutUser()}><LogOut size={17} />{t('common.signOut')}</button>
      </div>
    </div>
  );
};

export const ReviewsScreen: React.FC = () => {
  const { user } = useApp();
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (user) listReviewsForSeller(user.uid).then(setReviews).catch(e => { setError(describeError(e)); setReviews([]); }); }, [user]);
  const s = summarizeReviews(reviews ?? []);
  return (
    <div className="page">
      <ScreenHeader back="#/account" title={t('account.reviews')} />
      {error && <ErrorBox message={error} />}
      {reviews === null ? <Skeletons count={2} /> : reviews.length === 0 ? (
        <EmptyState icon={<BookOpen />} title="No reviews yet" body="Buyers can review you after a completed order. Ratings are never added or edited by GameMarket." />
      ) : (
        <div className="stack">
          <div className="card row between"><span className="muted">Average from the latest {s.count}</span><span className="stars"><Star /><b>{s.average?.toFixed(1)}</b></span></div>
          <div className="card">{reviews.map(rv => <div key={rv.id} className="review"><div className="row between"><b className="small">{rv.buyerName}</b><span className="stars"><Star />{rv.rating}</span></div><p className="muted small">{rv.comment}</p><span className="faint small">{formatDate(rv.createdAt)}</span></div>)}</div>
        </div>
      )}
    </div>
  );
};
