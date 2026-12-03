import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, SearchX, X } from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { describeError, listServices, type ServiceSort } from '../lib/marketplaceService.js';
import { SERVICE_CATEGORIES, filterServices } from '../lib/marketplaceValidation.js';
import { marketplaceHref, type Route } from '../lib/routes.js';
import { countryOptions } from '../lib/international.js';
import { t } from '../lib/i18n.js';
import { EmptyState, ErrorBox, ScreenHeader, ServiceCard, Skeletons, categoryLabel } from '../components/ui.js';
import { go } from '../app/useRoute.js';
import type { Listing, ListingCategory } from '../types.js';

type MarketRoute = Extract<Route, { name: 'marketplace' }>;

export const MarketplaceScreen: React.FC<{ route: MarketRoute }> = ({ route }) => {
  const category = (SERVICE_CATEGORIES as string[]).includes(route.category) ? (route.category as ListingCategory) : undefined;
  const country = route.country;
  const sort: ServiceSort = route.sort === 'top_rated' ? 'top_rated' : 'newest';
  const [items, setItems] = useState<Listing[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [term, setTerm] = useState(route.q);
  const [searchOpen, setSearchOpen] = useState(Boolean(route.q));
  const cursor = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const request = useRef(0);
  const countries = useMemo(() => countryOptions(), []);

  useEffect(() => { setTerm(route.q); if (route.q) setSearchOpen(true); }, [route.q]);

  const load = useCallback(async (append: boolean) => {
    const mine = ++request.current;
    if (append) setMore(true); else { setLoading(true); cursor.current = null; }
    setError('');
    try {
      const page = await listServices({ category, country: country || undefined, sort, cursor: append ? cursor.current : null });
      if (mine !== request.current) return;
      cursor.current = page.cursor; setHasMore(page.hasMore);
      setItems(prev => (append ? [...prev, ...page.items.filter(n => !prev.some(p => p.id === n.id))] : page.items));
    } catch (e) {
      if (mine === request.current) setError(describeError(e));
    } finally {
      if (mine === request.current) { setLoading(false); setMore(false); }
    }
  }, [category, country, sort]);
  useEffect(() => { void load(false); }, [load]);

  const visible = useMemo(() => filterServices(items, term), [items, term]);
  const navigateFilters = (next: Partial<{ category: string; country: string; sort: string }>) =>
    go(marketplaceHref({ category: category ?? 'all', country, sort, q: term.trim(), ...next }));

  return (
    <div className="page wide">
      <div className="stack">
        <ScreenHeader big title={t('market.title')} right={
          <button className="icon-btn" aria-label="Search" onClick={() => setSearchOpen(o => !o)}><Search size={22} /></button>} />
        {searchOpen && (
          <div className="search"><Search size={18} />
            <input autoFocus aria-label="Search services" placeholder={t('home.search')} value={term} onChange={e => setTerm(e.target.value)} />
            {term && <button aria-label="Clear search" onClick={() => setTerm('')}><X size={17} /></button>}
          </div>
        )}
        <div className="chips" role="tablist" aria-label="Categories">
          {(['all', ...SERVICE_CATEGORIES] as const).map(c => (
            <button key={c} role="tab" aria-selected={(category ?? 'all') === c} className={`chip${(category ?? 'all') === c ? ' on' : ''}`} onClick={() => navigateFilters({ category: c })}>
              {c === 'all' ? t('cat.all') : categoryLabel(c)}
            </button>
          ))}
        </div>
        <div className="form-row">
          <select className="select" aria-label="Country" value={country} onChange={e => navigateFilters({ country: e.target.value })}>
            <option value="">{t('market.anyCountry')}</option>
            {countries.map(c => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
          </select>
          <select className="select" aria-label="Sort" value={sort} onChange={e => navigateFilters({ sort: e.target.value })}>
            <option value="newest">{t('market.sortNewest')}</option>
            <option value="top_rated">{t('market.sortTop')}</option>
          </select>
        </div>
        <p className="faint small">Prices are shown in each provider's own currency. GameMarket does not convert currencies.</p>

        {error && <ErrorBox message={error} onRetry={() => load(false)} />}
        {loading ? <Skeletons count={4} /> : visible.length === 0 && !error ? (
          <EmptyState icon={<SearchX />} title={t('market.empty')} body={term ? `No loaded services match “${term}”.${hasMore ? ' Load more to keep searching.' : ''}` : t('market.emptyHint')} />
        ) : (
          <div className="svc-grid">{visible.map(s => <ServiceCard key={s.id} service={s} />)}</div>
        )}
        {term && hasMore && !loading && <p className="faint small center">Search looks through the services loaded so far.</p>}
        {hasMore && !loading && (
          <button className="btn btn-ghost btn-block" disabled={more} onClick={() => load(true)}>{more ? t('common.loading') : t('market.loadMore')}</button>
        )}
      </div>
    </div>
  );
};
