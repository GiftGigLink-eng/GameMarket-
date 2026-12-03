import React, { useEffect, useState } from 'react';
import { ExternalLink, Flag, Star } from 'lucide-react';
import { describeError, getPublicProfile, getVerification, listActiveServicesBySeller, listReviewsForSeller } from '../lib/marketplaceService.js';
import { combinedRating, isValidPortfolioUrl, summarizeReviews } from '../lib/marketplaceValidation.js';
import { countryFlag, countryName, formatDate } from '../lib/international.js';
import { Avatar, EmptyState, ErrorBox, ScreenHeader, ServiceCard, Spinner, VerifiedBadge } from '../components/ui.js';
import { ReportSheet } from '../components/ReportSheet.js';
import { useApp } from '../app/AppContext.js';
import type { Listing, PublicProfile, Review } from '../types.js';

export const ProviderScreen: React.FC<{ uid: string }> = ({ uid }) => {
  const { user } = useApp();
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(undefined);
  const [services, setServices] = useState<Listing[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    let live = true;
    setProfile(undefined); setError('');
    (async () => {
      try {
        const [p, s, r, v] = await Promise.all([getPublicProfile(uid), listActiveServicesBySeller(uid), listReviewsForSeller(uid).catch(() => []), getVerification(uid)]);
        if (!live) return;
        setProfile(p); setServices(s); setReviews(r); setVerified(Boolean(v));
      } catch (e) { if (live) { setError(describeError(e)); setProfile(null); } }
    })();
    return () => { live = false; };
  }, [uid]);

  if (profile === undefined) return <div className="page"><ScreenHeader back title="Provider" /><Spinner /></div>;
  if (!profile) return <div className="page"><ScreenHeader back title="Provider" />{error ? <ErrorBox message={error} /> : <EmptyState icon={<Star />} title="Profile not found" />}</div>;
  const rating = combinedRating(services);
  const fromReviews = summarizeReviews(reviews);
  const portfolioLinks = (profile.portfolioLinks ?? []).filter(isValidPortfolioUrl);

  return (
    <div className="page wide">
      <ScreenHeader back title="Provider" />
      <div className="stack">
        <div className="card stack" style={{ alignItems: 'center', textAlign: 'center' }}>
          <Avatar name={profile.displayName} size="lg" />
          <h2 className="screen-title">{profile.businessName ?? profile.displayName}</h2>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            {verified && <VerifiedBadge />}
            <span className="pill">{profile.providerType === 'business' ? 'Business' : profile.providerType === 'individual' ? 'Individual' : 'Member'}</span>
            {profile.country && <span className="pill">{countryFlag(profile.country)} {countryName(profile.country)}</span>}
          </div>
          {profile.location && <p className="faint small">{profile.location}</p>}
          {rating.average !== null
            ? <span className="stars"><Star /><b>{rating.average.toFixed(1)}</b>({rating.count} {rating.count === 1 ? 'review' : 'reviews'})</span>
            : <span className="muted small">No reviews yet</span>}
          {profile.bio && <p className="muted" style={{ whiteSpace: 'pre-wrap' }}>{profile.bio}</p>}
          {profile.skills.length > 0 && <div className="row wrap" style={{ justifyContent: 'center' }}>{profile.skills.map(s => <span className="pill" key={s}>{s}</span>)}</div>}
          {portfolioLinks.length > 0 && (
            <div className="stack" style={{ width: '100%', alignItems: 'center', gap: 6 }}>
              <span className="faint small">Portfolio & showcase links (external)</span>
              <div className="row wrap" style={{ justifyContent: 'center', gap: 8 }}>
                {portfolioLinks.map(url => {
                  const host = new URL(url).hostname.replace(/^www\./, '');
                  return (
                    <a key={url} className="pill" href={url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={12} />{host}
                    </a>
                  );
                })}
              </div>
            </div>
          )}
          {!verified && <p className="faint small">Not verified by GameMarket.</p>}
        </div>
        <h3 className="section-title">Services</h3>
        {services.length === 0 ? <p className="muted small">No active services right now.</p> : <div className="svc-grid">{services.map(s => <ServiceCard key={s.id} service={s} />)}</div>}
        <h3 className="section-title">Reviews{fromReviews.average !== null ? ` · ${fromReviews.average.toFixed(1)} avg` : ''}</h3>
        {reviews.length === 0 ? <p className="muted small">No reviews yet.</p> : (
          <div className="card">{reviews.map(rv => <div key={rv.id} className="review"><div className="row between"><b className="small">{rv.buyerName}</b><span className="stars"><Star />{rv.rating}</span></div><p className="muted small">{rv.comment}</p><span className="faint small">{formatDate(rv.createdAt)}</span></div>)}</div>
        )}
        {user && user.uid !== uid && <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setReporting(true)}><Flag size={14} />Report this member</button>}
      </div>
      {reporting && <ReportSheet targetType="user" targetId={uid} label="this member" onClose={() => setReporting(false)} />}
    </div>
  );
};
