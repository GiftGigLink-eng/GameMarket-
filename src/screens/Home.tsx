import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bell, MessageCircle, ReceiptText, Search, Sparkles } from 'lucide-react';
import { listServices, describeError } from '../lib/marketplaceService.js';
import { SERVICE_CATEGORIES, ratingOf } from '../lib/marketplaceValidation.js';
import { marketplaceHref, providerHref } from '../lib/routes.js';
import { countryFlag } from '../lib/international.js';
import { relativeTime } from '../lib/international.js';
import { t } from '../lib/i18n.js';
import { Brand, CategoryIcon, HeroArt } from '../components/art.js';
import { Avatar, EmptyState, ErrorBox, ServiceCard, Sheet, Skeletons, categoryLabel } from '../components/ui.js';
import { useApp } from '../app/AppContext.js';
import { go } from '../app/useRoute.js';
import type { Listing } from '../types.js';

export const HomeScreen: React.FC = () => {
  const { user, notifications } = useApp();
  const [top, setTop] = useState<Listing[]>([]);
  const [newest, setNewest] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [bell, setBell] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [a, b] = await Promise.all([listServices({ sort: 'top_rated', pageSize: 6 }), listServices({ sort: 'newest', pageSize: 6 })]);
      setTop(a.items.filter(s => ratingOf(s).count > 0));
      setNewest(b.items);
    } catch (e) { setError(describeError(e)); } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  // "Top rated providers" is derived from the top-rated listings only: one entry per provider.
  const providers = useMemo(() => {
    const seen = new Map<string, Listing>();
    for (const s of top) if (!seen.has(s.sellerId)) seen.set(s.sellerId, s);
    return [...seen.values()].slice(0, 6);
  }, [top]);

  return (
    <div className="page wide">
      <div className="stack">
        <header className="row between">
          <Brand />
          <button className="icon-btn" aria-label={`Notifications${notifications.length ? ` (${notifications.length})` : ''}`} onClick={() => user ? setBell(true) : go('#/auth')}>
            <Bell size={23} />{notifications.length > 0 && <span className="dot" />}
          </button>
        </header>

        <section className="hero" aria-label="Featured">
          <div className="hero-art"><HeroArt /></div>
          <div className="hero-copy">
            <h1>{t('home.heroTitle')}</h1>
            <p>{t('home.heroBody')}</p>
            <a className="btn btn-primary btn-sm" href="#/marketplace">{t('home.explore')} <ArrowRight size={16} /></a>
          </div>
        </section>

        <form className="search" role="search" onSubmit={e => { e.preventDefault(); go(marketplaceHref({ q: q.trim() })); }}>
          <Search size={19} /><input aria-label="Search services" placeholder={t('home.search')} value={q} onChange={e => setQ(e.target.value)} />
        </form>

        <section className="stack" aria-labelledby="pop">
          <div className="row between"><h2 id="pop" className="section-title">{t('home.popular')}</h2><a className="link" href="#/marketplace">{t('common.seeAll')} <ArrowRight size={15} /></a></div>
          <div className="cat-grid">
            {SERVICE_CATEGORIES.map(c => (
              <a key={c} className="cat-tile" href={marketplaceHref({ category: c })}><CategoryIcon category={c} />{categoryLabel(c)}</a>
            ))}
          </div>
        </section>

        {error && <ErrorBox message={error} onRetry={load} />}
        {loading ? <Skeletons count={2} /> : (
          <>
            {top.length > 0 && (
              <section className="stack" aria-labelledby="top">
                <div className="row between"><h2 id="top" className="section-title">{t('home.topRated')}</h2><a className="link" href={marketplaceHref({ sort: 'top_rated' })}>{t('common.seeAll')} <ArrowRight size={15} /></a></div>
                <div className="svc-grid">{top.map(s => <ServiceCard key={s.id} service={s} />)}</div>
              </section>
            )}
            {providers.length > 0 && (
              <section className="stack" aria-labelledby="prov">
                <h2 id="prov" className="section-title">{t('home.topProviders')}</h2>
                <div className="chips">
                  {providers.map(s => {
                    const r = ratingOf(s);
                    return <a key={s.sellerId} className="chip row" href={providerHref(s.sellerId)}><Avatar name={s.sellerName} size="sm" /> {s.sellerName} {countryFlag(s.sellerCountry)} · ★ {r.average?.toFixed(1)}</a>;
                  })}
                </div>
              </section>
            )}
            <section className="stack" aria-labelledby="new">
              <div className="row between"><h2 id="new" className="section-title">{t('home.newest')}</h2><a className="link" href="#/marketplace">{t('common.seeAll')} <ArrowRight size={15} /></a></div>
              {newest.length === 0 && !error ? (
                <EmptyState icon={<Sparkles />} title={t('market.empty')} body="Providers around the world are setting up. Be the first to list a service." action={<a className="btn btn-primary btn-sm" href="#/studio">Open Seller Studio</a>} />
              ) : <div className="svc-grid">{newest.map(s => <ServiceCard key={s.id} service={s} />)}</div>}
            </section>
          </>
        )}
      </div>

      {bell && (
        <Sheet title="Notifications" onClose={() => setBell(false)}>
          {notifications.length === 0 ? (
            <EmptyState icon={<Bell />} title="You're all caught up" body="Orders and messages that need you will show up here." />
          ) : (
            <div className="stack">
              {notifications.map(n => (
                <a key={n.id} className="list-item" href={n.href} onClick={() => setBell(false)}>
                  {n.kind === 'order' ? <ReceiptText className="faint" size={20} /> : <MessageCircle className="faint" size={20} />}
                  <span className="grow"><span className="small">{n.text}</span><br /><span className="faint small">{relativeTime(n.at)}</span></span>
                </a>
              ))}
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
};
