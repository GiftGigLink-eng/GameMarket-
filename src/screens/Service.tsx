import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Flag, Globe2, MessageCircle, Pencil, Share2, ShoppingBag, Star } from 'lucide-react';
import {
  createOrder, describeError, getPublicProfile, getService, getVerification, listReviewsForService, startConversation
} from '../lib/marketplaceService.js';
import { ratingOf, summarizeReviews, validateOrderBrief } from '../lib/marketplaceValidation.js';
import { conversationHref, orderHref, providerHref, shareUrl } from '../lib/routes.js';
import { countryName, formatDate, formatMoney, getLocale } from '../lib/international.js';
import { t } from '../lib/i18n.js';
import { ServiceArt } from '../components/art.js';
import { Avatar, CountryTag, EmptyState, ErrorBox, Field, Price, ScreenHeader, Sheet, Spinner, StatusPill, VerifiedBadge, categoryLongLabel } from '../components/ui.js';
import { ReportSheet } from '../components/ReportSheet.js';
import { useApp } from '../app/AppContext.js';
import { go } from '../app/useRoute.js';
import type { Listing, PublicProfile, Review } from '../types.js';

export const ServiceScreen: React.FC<{ id: string }> = ({ id }) => {
  const { user, profile: me, restriction, orders, toast } = useApp();
  const [service, setService] = useState<Listing | null | undefined>(undefined);
  const [seller, setSeller] = useState<PublicProfile | null>(null);
  const [verified, setVerified] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [error, setError] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(''); setService(undefined);
    try {
      const s = await getService(id);
      setService(s);
      if (!s) return;
      const [p, v, r] = await Promise.all([getPublicProfile(s.sellerId), getVerification(s.sellerId), listReviewsForService(id).catch(() => [])]);
      setSeller(p); setVerified(Boolean(v)); setReviews(r);
    } catch (e) { setError(describeError(e)); setService(null); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (service === undefined) return <div className="page"><ScreenHeader back title={t('service.title')} /><Spinner /></div>;
  if (!service) return (
    <div className="page"><ScreenHeader back title={t('service.title')} />
      {error ? <ErrorBox message={error} onRetry={load} /> : <EmptyState icon={<Star />} title="Service not available" body="This listing may have been paused or removed by its provider." action={<a className="btn btn-ghost btn-sm" href="#/marketplace">Browse the marketplace</a>} />}
    </div>
  );

  const own = user?.uid === service.sellerId;
  const r = ratingOf(service);
  const reviewSummary = summarizeReviews(reviews);

  const share = async () => {
    const url = shareUrl(service.id, window.location.href);
    try {
      if (navigator.share) { await navigator.share({ title: service.title, text: service.description.slice(0, 100), url }); return; }
      await navigator.clipboard.writeText(url); toast('Link copied.');
    } catch { /* the person closed the share sheet */ }
  };
  const message = async () => {
    if (!user) return go('#/auth');
    setBusy(true);
    try { go(conversationHref(await startConversation(service.sellerId, service.id))); }
    catch (e) { toast(describeError(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="page wide">
      <ScreenHeader back title={t('service.title')} right={<button className="icon-btn" onClick={share} aria-label="Share"><Share2 size={20} /></button>} />
      <div className="detail-grid">
        <div className="stack">
          <div className="banner">
            <ServiceArt category={service.category} seed={service.id} />
            {r.count > 0 && r.average !== null && <span className="rate"><Star />{r.average.toFixed(1)} ({r.count} {r.count === 1 ? 'review' : 'reviews'})</span>}
          </div>
          <div className="row wrap"><span className="pill">{categoryLongLabel(service.category)}</span>{service.game && <span className="pill">{service.game}</span>}{service.status !== 'active' && <StatusPill status={service.status} />}</div>
          <h2 className="screen-title">{service.title}</h2>
          <p className="muted" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{service.description}</p>
          {service.highlights?.length > 0 && (
            <div><h3 className="section-title" style={{ marginBottom: 10 }}>{t('service.included')}</h3>
              <ul className="included">{service.highlights.map(h => <li key={h}><CheckCircle2 />{h}</li>)}</ul></div>
          )}
          <div className="row wrap muted small">
            <span className="row" style={{ gap: 6 }}><Clock3 size={15} />{t('service.delivery')}: {service.deliveryDays} {service.deliveryDays === 1 ? 'day' : 'days'}</span>
            <span className="row" style={{ gap: 6 }}><Globe2 size={15} />Provider in {countryName(service.sellerCountry)}</span>
          </div>
        </div>

        <div className="stack">
          <div className="card stack">
            <div className="row between"><Price amount={service.priceAmount} currency={service.currency} pricingType={service.pricingType} size="xl" />{service.status === 'active' && <span className="pill success">Accepting requests</span>}</div>
            <p className="faint small">Price is set by the provider in {service.currency}. {service.pricingType === 'starting_at' ? 'The final price is agreed with the provider.' : ''}</p>
            <div className="notice">{t('notice.noPayments')}</div>
            {own ? (
              <a className="btn btn-primary btn-block" href={`#/studio/edit/${encodeURIComponent(service.id)}`}><Pencil size={17} />Edit this listing</a>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {restriction && <p className="error">Your account is restricted: {restriction.reason}</p>}
                <button className="btn btn-primary btn-block" disabled={service.status !== 'active' || Boolean(restriction)} onClick={() => user ? setRequesting(true) : go('#/auth')}><ShoppingBag size={18} />{t('service.request')}</button>
                <button className="btn btn-ghost btn-block" disabled={busy || Boolean(restriction)} onClick={message}><MessageCircle size={18} />{t('service.message')}</button>
              </div>
            )}
          </div>

          <div className="card stack" aria-label={t('service.seller')}>
            <h3 className="section-title">{t('service.seller')}</h3>
            <div className="row">
              <Avatar name={service.sellerName} />
              <div className="grow">
                <div className="row wrap" style={{ gap: 6 }}><b>{seller?.businessName ?? service.sellerName}</b>{verified && <VerifiedBadge />}</div>
                <div className="faint small">{seller?.providerType === 'business' ? 'Business' : seller?.providerType === 'individual' ? 'Individual' : 'Provider'} · <CountryTag code={service.sellerCountry} /></div>
              </div>
              <a className="btn btn-ghost btn-sm" href={providerHref(service.sellerId)}>{t('common.viewProfile')}</a>
            </div>
            {!verified && <p className="faint small">This provider has not been verified by GameMarket. Verification is optional and reviewed manually.</p>}
          </div>

          <div className="card stack">
            <div className="row between"><h3 className="section-title">{t('service.reviews')}</h3>{reviewSummary.average !== null && <span className="stars"><Star /><b>{reviewSummary.average.toFixed(1)}</b></span>}</div>
            {reviews.length === 0 ? <p className="muted small">{t('common.noReviews')}. Reviews can only be left by buyers after a completed order.</p> : reviews.map(rv => (
              <div key={rv.id} className="review"><div className="row between"><b className="small">{rv.buyerName}</b><span className="stars"><Star />{rv.rating}</span></div><p className="muted small">{rv.comment}</p><span className="faint small">{formatDate(rv.createdAt)}</span></div>
            ))}
          </div>
          {!own && user && <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setReporting(true)}><Flag size={14} />{t('service.report')}</button>}
        </div>
      </div>

      {requesting && <RequestSheet service={service} buyerName={me?.displayName ?? ''} onClose={() => setRequesting(false)} onDone={async orderId => { setRequesting(false); await orders.load(true); toast('Request sent to the provider.'); go(orderHref(orderId)); }} />}
      {reporting && <ReportSheet targetType="service" targetId={service.id} label="this service" onClose={() => setReporting(false)} />}
    </div>
  );
};

const RequestSheet: React.FC<{ service: Listing; buyerName: string; onClose: () => void; onDone: (orderId: string) => void }> = ({ service, onClose, onDone }) => {
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const check = validateOrderBrief(brief);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { onDone(await createOrder(service, brief)); } catch (err) { setError(describeError(err)); setBusy(false); }
  };
  const money = formatMoney(service.priceAmount, service.currency, getLocale());
  return (
    <Sheet title={t('service.request')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="card tight"><b>{service.title}</b><div className="muted small">Listed at {service.pricingType === 'starting_at' ? 'from ' : ''}{money.text} {money.code} · about {service.deliveryDays} {service.deliveryDays === 1 ? 'day' : 'days'}</div></div>
        <Field label="What do you need?" hint="20–1,200 characters. Describe your goal, deadline and anything the provider should know."><textarea className="textarea" required minLength={20} maxLength={1200} value={brief} onChange={e => setBrief(e.target.value)} /></Field>
        <div className="notice">{t('notice.noPayments')} Agree payment details with the provider yourself; never share passwords.</div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || !check.isValid}>{busy ? 'Sending…' : 'Send request'}</button>
      </form>
    </Sheet>
  );
};
