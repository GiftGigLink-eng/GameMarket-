import React, { useEffect } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, Star, X, LoaderCircle } from 'lucide-react';
import type { Listing, ListingCategory, OrderStatus } from '../types.js';
import { formatMoney, getLocale, countryFlag, countryName } from '../lib/international.js';
import { CATEGORY_LABELS, ratingOf } from '../lib/marketplaceValidation.js';
import { t } from '../lib/i18n.js';
import { ServiceArt } from './art.js';

export const categoryLabel = (c: string) => t(`cat.${c}`) !== `cat.${c}` ? t(`cat.${c}`) : (CATEGORY_LABELS as Record<string, string>)[c] ?? c;
export const categoryLongLabel = (c: string) => t(`cat.long.${c}`) !== `cat.long.${c}` ? t(`cat.long.${c}`) : categoryLabel(c);
export const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase();

/** Price in the provider's own currency with an explicit ISO code. Never converted. */
export const Price: React.FC<{ amount?: number; currency?: string; pricingType?: string; size?: 'md' | 'xl' }> = ({ amount, currency, pricingType, size = 'md' }) => {
  if (typeof amount !== 'number' || !currency) return <span className="price">Contact for pricing</span>;
  const { text, code } = formatMoney(amount, currency, getLocale());
  return (
    <span className={`price${size === 'xl' ? ' xl' : ''}`} aria-label={`${pricingType === 'starting_at' ? 'From ' : ''}${text} ${code}`}>
      {pricingType === 'starting_at' && <span className="from">From</span>}{text}<small>{code}</small>
    </span>
  );
};

export const Rating: React.FC<{ listing: { ratingCount?: number; ratingSum?: number }; long?: boolean }> = ({ listing, long }) => {
  const r = ratingOf(listing);
  if (!r.count || r.average === null) return <span className="new-tag">New</span>;
  return <span className="stars"><Star /><b>{r.average.toFixed(1)}</b>({r.count}{long ? (r.count === 1 ? ' review' : ' reviews') : ''})</span>;
};

export const VerifiedBadge: React.FC = () => (
  <span className="pill verified" title="Verified by a GameMarket administrator"><BadgeCheck size={13} />{t('account.verified')}</span>
);

export const CountryTag: React.FC<{ code?: string }> = ({ code }) => code ? <span className="faint small">{countryFlag(code)} {countryName(code)}</span> : null;

export const Avatar: React.FC<{ name: string; size?: 'sm' | 'md' | 'lg' }> = ({ name, size = 'md' }) => (
  <span className={`avatar${size === 'md' ? '' : ` ${size}`}`} aria-hidden="true">{initial(name)}</span>
);

const STATUS_CLASS: Record<string, string> = { completed: 'success', delivered: 'success', active: 'success', accepted: '', in_progress: 'warn', requested: 'warn', paused: 'warn', declined: 'danger', cancelled: 'danger', removed: 'danger' };
export const StatusPill: React.FC<{ status: OrderStatus | string }> = ({ status }) => (
  <span className={`pill ${STATUS_CLASS[status] ?? ''}`}>{t(`status.${status}`)}</span>
);

export const ServiceThumb: React.FC<{ category: ListingCategory | 'all'; seed: string; rating?: { ratingCount?: number; ratingSum?: number } }> = ({ category, seed, rating }) => {
  const r = rating ? ratingOf(rating) : null;
  return (
    <div className="svc-thumb">
      <ServiceArt category={category} seed={seed} />
      {r && r.count > 0 && r.average !== null && <span className="rate"><Star />{r.average.toFixed(1)}</span>}
    </div>
  );
};

export const ServiceCard: React.FC<{ service: Listing }> = ({ service }) => (
  <a className="svc-card" href={`#/service/${encodeURIComponent(service.id)}`}>
    <ServiceThumb category={service.category} seed={service.id} rating={service} />
    <div className="svc-body">
      <h3 className="clamp2">{service.title}</h3>
      <p className="clamp2">{service.description}</p>
      <div className="svc-meta"><Rating listing={service} /><CountryTag code={service.sellerCountry} /></div>
      <Price amount={service.priceAmount} currency={service.currency} pricingType={service.pricingType} />
    </div>
    <span className="svc-go" aria-hidden="true"><ArrowRight /></span>
  </a>
);

export const ScreenHeader: React.FC<{ title: string; back?: string | boolean; right?: React.ReactNode; big?: boolean }> = ({ title, back, right, big }) => (
  <header className={`screen-head${big ? ' big' : ''}`}>
    {back ? <a className="icon-btn" href={typeof back === 'string' ? back : undefined} onClick={typeof back === 'string' ? undefined : (e => { e.preventDefault(); history.length > 1 ? history.back() : (location.hash = '/home'); })} aria-label={t('common.back')}><ArrowLeft size={22} /></a> : null}
    <h1 className="title clamp1">{title}</h1>
    {right}
  </header>
);

export const Spinner: React.FC<{ label?: string }> = ({ label }) => (
  <div className="row" role="status" style={{ justifyContent: 'center', padding: 24 }}><LoaderCircle className="spin" size={20} /><span className="muted small">{label ?? t('common.loading')}</span></div>
);

export const Skeletons: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="stack" aria-busy="true" aria-label="Loading">{Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" />)}</div>
);

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; body?: string; action?: React.ReactNode }> = ({ icon, title, body, action }) => (
  <div className="empty">{icon}<h3>{title}</h3>{body && <p className="small">{body}</p>}{action}</div>
);

export const ErrorBox: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="error" role="alert">{message}{onRetry && <> <button className="link" onClick={onRetry}>{t('common.retry')}</button></>}</div>
);

export const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grab" />
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2 className="section-title">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </section>
    </div>
  );
};

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="field">{label}{children}{hint && <span className="hint">{hint}</span>}</label>
);
