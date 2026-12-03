import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, CheckCircle2, Circle, Package, Pause, Pencil, Play, Plus, ShieldCheck } from 'lucide-react';
import {
  createService, describeError, getMyVerificationRequest, getService, setServiceStatus, submitVerificationRequest,
  updatePublicProfile, updateService
} from '../lib/marketplaceService.js';
import {
  CATEGORY_LABELS, PRICING_TYPES, PROVIDER_TYPES, SERVICE_CATEGORIES, combinedRating, normalizeHighlights,
  normalizePortfolioLinks, normalizeSkills, normalizeTags, orderNeedsAction, providerReadiness, validatePrice,
  validateProfileUpdate, validateServiceDraft, validateVerificationNote
} from '../lib/marketplaceValidation.js';
import { CURRENCY_CODES, countryName, countryOptions, currencyName, formatPriceLine, getLocale, suggestedCurrencyFor } from '../lib/international.js';
import { orderHref } from '../lib/routes.js';
import { t } from '../lib/i18n.js';
import { EmptyState, ErrorBox, Field, Price, ScreenHeader, ServiceThumb, Skeletons, Spinner, StatusPill, VerifiedBadge, categoryLongLabel } from '../components/ui.js';
import { useApp } from '../app/AppContext.js';
import { go } from '../app/useRoute.js';
import type { Listing, ListingCategory, PricingType, ProviderType, VerificationRequest } from '../types.js';

/* ---------------- provider profile / onboarding ---------------- */
const ProviderSetup: React.FC<{ onDone?: () => void; compact?: boolean; hasExistingListings?: boolean }> = ({ onDone, compact, hasExistingListings }) => {
  const { profile, refreshSession, toast, user } = useApp();
  const countries = useMemo(() => countryOptions(), []);
  const [displayName, setDisplayName] = useState(profile?.displayName ?? user?.displayName ?? '');
  const [country, setCountry] = useState(profile?.country ?? '');
  const [providerType, setProviderType] = useState<ProviderType | ''>(profile?.providerType ?? '');
  const [businessName, setBusinessName] = useState(profile?.businessName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [skills, setSkills] = useState((profile?.skills ?? []).join(', '));
  const [location, setLocation] = useState(profile?.location ?? '');
  const [portfolioLinks, setPortfolioLinks] = useState((profile?.portfolioLinks ?? []).join('\n'));
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const accepted = Boolean(profile?.policyAcceptedAt);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(prev => prev || profile.displayName);
    setCountry(prev => prev || profile.country);
    setProviderType(prev => prev || profile.providerType || '');
    setBusinessName(prev => prev || profile.businessName || '');
    setBio(prev => prev || profile.bio);
    setSkills(prev => prev || (profile.skills ?? []).join(', '));
    setLocation(prev => prev || profile.location);
    setPortfolioLinks(prev => prev || (profile.portfolioLinks ?? []).join('\n'));
  }, [profile]);

  const draftCheck = validateProfileUpdate(
    {
      displayName: displayName.trim(),
      bio: bio.trim(),
      location: location.trim(),
      skills: normalizeSkills(skills),
      country,
      providerType: providerType || undefined,
      businessName: businessName.trim(),
      portfolioLinks: normalizePortfolioLinks(portfolioLinks)
    },
    profile,
    accept
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (!providerType) throw new Error('Choose whether you offer services as an individual or a business.');
      if (!country) throw new Error('Choose your country.');
      if (!accepted && !accept) throw new Error('Accept the provider policies to continue.');
      if (!draftCheck.isValid) throw new Error(draftCheck.errors[0]);
      await updatePublicProfile({
        displayName, bio, skills: normalizeSkills(skills), location, country,
        providerType, businessName, portfolioLinks: normalizePortfolioLinks(portfolioLinks),
        acceptPolicy: accept
      });
      await refreshSession(); toast('Provider profile saved.'); onDone?.();
    } catch (err) { setError(describeError(err)); } finally { setBusy(false); }
  };

  return (
    <form className="form" onSubmit={submit}>
      <div className="form-row">
        <Field label="Display name"><input className="input" required minLength={2} maxLength={30} value={displayName} onChange={e => setDisplayName(e.target.value)} /></Field>
        <Field label="Country"><select className="select" required value={country} onChange={e => setCountry(e.target.value)}><option value="">Select…</option>{countries.map(c => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}</select></Field>
      </div>
      <div><div className="field" style={{ marginBottom: 6 }}>I offer services as</div>
        <div className="radio-row" role="radiogroup" aria-label="Provider type">
          {PROVIDER_TYPES.map(p => (
            <button type="button" key={p} role="radio" aria-checked={providerType === p} className={`radio-card${providerType === p ? ' on' : ''}`} onClick={() => setProviderType(p)}>
              <b>{p === 'individual' ? 'Individual' : 'Business'}</b><span>{p === 'individual' ? 'Freelancer, coach, creator' : 'Studio, agency, organisation'}</span>
            </button>
          ))}
        </div></div>
      {providerType === 'business' && <Field label="Business name"><input className="input" required minLength={2} maxLength={60} value={businessName} onChange={e => setBusinessName(e.target.value)} /></Field>}
      {!compact && (
        <>
          <Field label="Bio" hint="Up to 300 characters."><textarea className="textarea" maxLength={300} value={bio} onChange={e => setBio(e.target.value)} /></Field>
          <div className="form-row">
            <Field label="Skills" hint="Comma separated, up to 8."><input className="input" value={skills} onChange={e => setSkills(e.target.value)} /></Field>
            <Field label="City or region (optional)"><input className="input" maxLength={50} value={location} onChange={e => setLocation(e.target.value)} /></Field>
          </div>
          <Field
            label="Portfolio links (optional)"
            hint="One HTTPS link per line (up to 4) from YouTube, Twitch, Behance, ArtStation, Dribbble, GitHub, Figma, or Vimeo. Image uploads are not supported on the free Spark plan."
          >
            <textarea className="textarea" style={{ minHeight: 82 }} placeholder="https://www.behance.net/your-work" value={portfolioLinks} onChange={e => setPortfolioLinks(e.target.value)} />
          </Field>
        </>
      )}
      {hasExistingListings && (
        <p className="faint small">Existing published listings keep their original country, display name, and currency; new listings will use any updated country and currency defaults.</p>
      )}
      {accepted ? <p className="success-note"><CheckCircle2 size={15} style={{ display: 'inline', marginRight: 6 }} />Provider policies accepted.</p> : (
        <label className="check"><input type="checkbox" checked={accept} onChange={e => setAccept(e.target.checked)} />
          <span>I will describe my services honestly, deliver what I promise, follow the law where I live, and I understand that GameMarket does not process payments or guarantee orders. I will not ask for passwords or accounts to be shared.</span></label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save provider profile'}</button>
    </form>
  );
};

/* ---------------- verification ---------------- */
const VerificationCard: React.FC = () => {
  const { verified, toast } = useApp();
  const [request, setRequest] = useState<VerificationRequest | null | undefined>(undefined);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => getMyVerificationRequest().then(setRequest).catch(() => setRequest(null)), []);
  useEffect(() => { void load(); }, [load]);
  const check = validateVerificationNote(note);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await submitVerificationRequest(note); setNote(''); await load(); toast('Verification request sent.'); }
    catch (err) { setError(describeError(err)); } finally { setBusy(false); }
  };
  return (
    <section className="card stack" aria-labelledby="verif">
      <h3 id="verif" className="section-title row"><ShieldCheck size={18} />Verification</h3>
      {verified ? <div className="row"><VerifiedBadge /><span className="muted small">An administrator verified your provider profile.</span></div>
        : request === undefined ? <Spinner /> : request && request.status === 'pending' ? <p className="muted small">Your request is waiting for an administrator. The badge appears only after it is approved.</p>
        : request && request.status === 'approved' ? <p className="muted small">Your request was approved earlier but the badge is not active. Contact support if this looks wrong.</p>
        : (
          <form className="form" onSubmit={submit}>
            {(request?.status === 'rejected' || request?.status === 'revoked') && <p className="error">Your last request was {request.status === 'revoked' ? 'revoked' : 'declined'}{request.decisionNote ? `: ${request.decisionNote}` : '.'} You can add more evidence and resubmit.</p>}
            <p className="muted small">Verification is optional and reviewed by people. Share links that show who you are or what you have delivered (portfolio, channel, company page). Do not send ID numbers or passwords.</p>
            <Field label="Evidence and links" hint="20–500 characters."><textarea className="textarea" maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></Field>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn btn-ghost" disabled={busy || !check.isValid}>{busy ? 'Sending…' : 'Request verification'}</button>
          </form>
        )}
    </section>
  );
};

/* ---------------- Seller Studio dashboard ---------------- */
export const StudioScreen: React.FC = () => {
  const { user, profile, profileChecked, orders, myServices } = useApp();
  const [editing, setEditing] = useState(false);
  const { load: loadOrders } = orders;
  const { load: loadServices } = myServices;
  useEffect(() => { void loadOrders(true); void loadServices(true); }, [loadOrders, loadServices]);
  const uid = user?.uid ?? '';
  const readiness = providerReadiness(profile);
  const incoming = orders.items.filter(o => o.sellerId === uid);
  const waiting = incoming.filter(o => orderNeedsAction(o, uid));
  const done = incoming.filter(o => o.status === 'completed').length;
  const rating = combinedRating(myServices.items);
  const active = myServices.items.filter(s => s.status === 'active').length;

  if (!profileChecked) return <div className="page"><Spinner /></div>;
  return (
    <div className="page wide">
      <ScreenHeader back="#/account" title={t('account.studio')} />
      <div className="stack">
        {!readiness.ready || editing ? (
          <section className="card stack">
            <h2 className="section-title">{readiness.ready ? 'Edit provider profile' : 'Set up your provider profile'}</h2>
            {!readiness.ready && <>
              <p className="muted small">GameMarket is open to everyone, with a short setup before you publish. It makes listings clear for buyers worldwide.</p>
              <ul className="included" aria-label="Setup checklist">
                {[
                  'country',
                  'provider type',
                  ...(profile?.providerType === 'business' || readiness.missing.includes('business name') ? ['business name'] : []),
                  'policy acceptance'
                ].map(k => <li key={k}>{readiness.missing.includes(k) ? <Circle style={{ color: 'var(--text-3)' }} /> : <CheckCircle2 />}{k[0].toUpperCase() + k.slice(1)}</li>)}
              </ul></>}
            <ProviderSetup onDone={() => setEditing(false)} hasExistingListings={myServices.items.length > 0} />
          </section>
        ) : (
          <>
            <div className="stat-grid">
              <div className="stat"><b>{active}</b><span>Active listings</span></div>
              <div className="stat"><b>{waiting.length}</b><span>Orders need you</span></div>
              <div className="stat"><b>{done}</b><span>Completed orders</span></div>
              <div className="stat"><b>{rating.average !== null ? rating.average.toFixed(1) : '—'}</b><span>{rating.count ? `${rating.count} review${rating.count === 1 ? '' : 's'}` : 'No reviews yet'}</span></div>
            </div>
            <div className="row wrap"><a className="btn btn-primary" href="#/studio/new"><Plus size={18} />New listing</a><a className="btn btn-ghost" href="#/listings">My listings</a><button className="btn btn-ghost" onClick={() => setEditing(true)}>Edit provider profile</button></div>
            <section className="stack" aria-labelledby="inc">
              <h2 id="inc" className="section-title">Incoming orders</h2>
              {orders.loading && orders.items.length === 0 ? <Skeletons count={1} /> : incoming.length === 0 ? <p className="muted small">No orders yet. Share your listing link to get your first request.</p> : (
                <div className="stack" style={{ gap: 8 }}>
                  {incoming.slice(0, 6).map(o => (
                    <a key={o.id} className="list-item" href={orderHref(o.id)}>
                      <div className="grow"><b className="clamp1">{o.serviceTitle}</b><div className="faint small">From {o.buyerName}</div></div><StatusPill status={o.status} />
                    </a>
                  ))}
                </div>
              )}
            </section>
            <VerificationCard />
          </>
        )}
        <div className="notice">{t('notice.noPayments')}</div>
      </div>
    </div>
  );
};

/* ---------------- my listings ---------------- */
export const ListingsScreen: React.FC = () => {
  const { myServices, toast, profile } = useApp();
  const { load } = myServices;
  const [busyId, setBusyId] = useState('');
  useEffect(() => { void load(true); }, [load]);
  const toggle = async (s: Listing) => {
    setBusyId(s.id);
    try { await setServiceStatus(s.id, s.status === 'active' ? 'paused' : 'active'); await load(true); toast(s.status === 'active' ? 'Listing paused.' : 'Listing is live again.'); }
    catch (e) { toast(describeError(e), 'error'); } finally { setBusyId(''); }
  };
  return (
    <div className="page wide">
      <ScreenHeader back="#/account" title={t('account.listings')} right={<a className="btn btn-primary btn-sm" href="#/studio/new"><Plus size={16} />New</a>} />
      <div className="stack">
        {myServices.error && <ErrorBox message={myServices.error} onRetry={() => load(true)} />}
        {myServices.loading && myServices.items.length === 0 ? <Skeletons /> : myServices.items.length === 0 && !myServices.error ? (
          <EmptyState icon={<Package />} title="No listings yet" body={providerReadiness(profile).ready ? 'Create your first service listing.' : 'Finish your provider profile in Seller Studio, then publish your first listing.'} action={<a className="btn btn-primary btn-sm" href={providerReadiness(profile).ready ? '#/studio/new' : '#/studio'}>{providerReadiness(profile).ready ? 'Create listing' : 'Open Seller Studio'}</a>} />
        ) : myServices.items.map(s => (
          <div key={s.id} className="card stack">
            <div className="row"><ServiceThumb category={s.category} seed={s.id} rating={s} /><div className="grow stack" style={{ gap: 4 }}>
              <a href={`#/service/${encodeURIComponent(s.id)}`}><b className="clamp2">{s.title}</b></a>
              <Price amount={s.priceAmount} currency={s.currency} pricingType={s.pricingType} />
              <div className="row wrap" style={{ gap: 8 }}><StatusPill status={s.status} /><span className="faint small">{categoryLongLabel(s.category)}</span></div>
            </div></div>
            {s.status === 'removed' && <p className="error small">Removed by moderation{s.moderationNote ? `: ${s.moderationNote}` : '.'} It cannot be edited or reactivated.</p>}
            {s.status !== 'removed' && (
              <div className="row wrap">
                <a className="btn btn-ghost btn-sm" href={`#/studio/edit/${encodeURIComponent(s.id)}`}><Pencil size={14} />Edit</a>
                <button className="btn btn-ghost btn-sm" disabled={busyId === s.id} onClick={() => toggle(s)}>{s.status === 'active' ? <><Pause size={14} />Pause</> : <><Play size={14} />Resume</>}</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

/* ---------------- listing form ---------------- */
export const ServiceFormScreen: React.FC<{ id?: string }> = ({ id }) => {
  const { user, profile, profileChecked, restriction, myServices, toast } = useApp();
  const [loaded, setLoaded] = useState(!id);
  const [loadError, setLoadError] = useState('');
  const [unavailableReason, setUnavailableReason] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ListingCategory>('coaching');
  const [game, setGame] = useState('');
  const [pricingType, setPricingType] = useState<PricingType>('fixed');
  const [priceAmount, setPriceAmount] = useState('');
  const currencySuggestion = suggestedCurrencyFor(profile?.country);
  const [currency, setCurrency] = useState(() => currencySuggestion.currency);
  const currencyTouched = useRef(false);
  const [deliveryDays, setDeliveryDays] = useState('3');
  const [highlights, setHighlights] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const readiness = providerReadiness(profile);

  useEffect(() => {
    if (!id && profileChecked && !currencyTouched.current) {
      setCurrency(suggestedCurrencyFor(profile?.country).currency);
    }
  }, [id, profileChecked, profile?.country]);

  const loadListing = useCallback(async () => {
    if (!id) {
      setLoaded(true);
      setLoadError('');
      setUnavailableReason('');
      setError('');
      setTitle('');
      setDescription('');
      setCategory('coaching');
      setGame('');
      setPricingType('fixed');
      setPriceAmount('');
      currencyTouched.current = false;
      setCurrency(suggestedCurrencyFor(profile?.country).currency);
      setDeliveryDays('3');
      setHighlights('');
      setTags('');
      return;
    }
    setLoaded(false);
    setLoadError('');
    setUnavailableReason('');
    setError('');
    try {
      const s = myServices.items.find(x => x.id === id) ?? await getService(id);
      if (!s) {
        setUnavailableReason('This listing could not be found or you do not have permission to edit it.');
        return;
      }
      if (user && s.sellerId !== user.uid) {
        setUnavailableReason('Only the provider who owns this listing can edit it.');
        return;
      }
      if (s.status === 'removed') {
        setUnavailableReason(`Removed by moderation${s.moderationNote ? `: ${s.moderationNote}` : '.'} It cannot be edited or reactivated.`);
        return;
      }
      setTitle(s.title); setDescription(s.description); setCategory(s.category); setGame(s.game ?? '');
      setPricingType(s.pricingType); setPriceAmount(String(s.priceAmount)); setCurrency(s.currency);
      currencyTouched.current = true;
      setDeliveryDays(String(s.deliveryDays)); setHighlights((s.highlights ?? []).join('\n')); setTags((s.tags ?? []).join(', '));
    } catch (e) {
      setLoadError(describeError(e));
    } finally {
      setLoaded(true);
    }
  }, [id, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!profileChecked) return;
    void loadListing();
  }, [profileChecked, loadListing]);

  const draft = {
    title: title.trim(), description: description.trim(), category, game: game.trim(), pricingType, priceAmount: Number(priceAmount),
    currency, deliveryDays: Number(deliveryDays), tags: normalizeTags(tags), highlights: normalizeHighlights(highlights)
  };
  const check = validateServiceDraft(draft);
  const countries = countryOptions();
  void countries;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (id) await updateService(id, draft); else await createService(draft);
      await myServices.load(true); toast(id ? 'Listing updated.' : 'Listing published.'); go('#/listings');
    } catch (err) { setError(describeError(err)); } finally { setBusy(false); }
  };

  if (!profileChecked) return <div className="page"><ScreenHeader back={id ? '#/listings' : '#/studio'} title={id ? 'Edit listing' : 'New listing'} /><Spinner /></div>;
  if (!readiness.ready && !id) return (
    <div className="page"><ScreenHeader back="#/studio" title="New listing" />
      <EmptyState icon={<ShieldCheck />} title="Finish your provider profile first" body={`Missing: ${readiness.missing.join(', ')}.`} action={<a className="btn btn-primary btn-sm" href="#/studio">Open Seller Studio</a>} /></div>
  );
  if (!loaded) return <div className="page"><ScreenHeader back="#/listings" title="Edit listing" /><Spinner /></div>;
  if (id && loadError) return (
    <div className="page"><ScreenHeader back="#/listings" title="Edit listing" /><ErrorBox message={loadError} onRetry={() => void loadListing()} /></div>
  );
  if (id && unavailableReason) return (
    <div className="page"><ScreenHeader back="#/listings" title="Edit listing" />
      <EmptyState icon={<Package />} title="Listing not available" body={unavailableReason} action={<a className="btn btn-ghost btn-sm" href="#/listings">Back to my listings</a>} /></div>
  );

  return (
    <div className="page">
      <ScreenHeader back="#/listings" title={id ? 'Edit listing' : 'New listing'} />
      <form className="form" onSubmit={submit}>
        {restriction && <p className="error">Your account is restricted, so changes will be rejected.</p>}
        <Field label="Title" hint="8–90 characters."><input className="input" required minLength={8} maxLength={90} value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <div className="form-row">
          <Field label="Category"><select className="select" value={category} onChange={e => setCategory(e.target.value as ListingCategory)}>{SERVICE_CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select></Field>
          <Field label="Game (optional)"><input className="input" maxLength={50} value={game} onChange={e => setGame(e.target.value)} /></Field>
        </div>
        <Field label="Description" hint="30–1,600 characters. Be specific about what you deliver."><textarea className="textarea" required minLength={30} maxLength={1600} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <div className="form-row">
          <Field label="Price type"><select className="select" value={pricingType} onChange={e => setPricingType(e.target.value as PricingType)}>{PRICING_TYPES.map(p => <option key={p} value={p}>{p === 'fixed' ? 'Fixed price' : 'Starting at'}</option>)}</select></Field>
          <Field label="Amount"><input className="input" inputMode="decimal" required value={priceAmount} onChange={e => setPriceAmount(e.target.value)} /></Field>
        </div>
        <Field label="Currency" hint="Buyers see your price in this ISO 4217 currency with its code. GameMarket never converts prices.">
          <select className="select" value={currency} onChange={e => { currencyTouched.current = true; setCurrency(e.target.value); }}>
            {!CURRENCY_CODES.includes(currency) && <option value={currency}>{currency}</option>}
            {CURRENCY_CODES.map(c => <option key={c} value={c}>{c} — {currencyName(c)}</option>)}
          </select>
        </Field>
        {!id && currencySuggestion.isFallback && !currencyTouched.current && (
          <p className="faint small">
            {profile?.country
              ? `No single local currency is assigned for ${countryName(profile.country)} — USD is selected as a fallback. You can pick any supported currency above.`
              : 'No country set on your profile yet — USD is selected as a fallback.'}
          </p>
        )}
        {validatePrice(draft).isValid && <p className="muted small">Buyers will see: <b>{formatPriceLine(draft, getLocale())}</b></p>}
        <Field label="Delivery time (days)"><input className="input" type="number" min={1} max={60} required value={deliveryDays} onChange={e => setDeliveryDays(e.target.value)} /></Field>
        <Field label="What's included" hint="One per line, up to 5."><textarea className="textarea" style={{ minHeight: 90 }} value={highlights} onChange={e => setHighlights(e.target.value)} /></Field>
        <Field label="Tags" hint="Comma separated, up to 8."><input className="input" value={tags} onChange={e => setTags(e.target.value)} /></Field>
        {!check.isValid && (title || description || priceAmount) && <p className="faint small">{check.errors[0]}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || !check.isValid}>{busy ? 'Saving…' : id ? 'Save changes' : 'Publish listing'}</button>
        <p className="faint small">Your country and display name are taken from your profile. Listings use generated category artwork in this release (image uploads are deferred on the Spark plan), and ratings come only from real reviews.</p>
      </form>
    </div>
  );
};
