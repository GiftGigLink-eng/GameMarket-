import React, { useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../lib/firebase.js';
import {
  currencyDigits, detectLocale, detectTimeZone, formatDateTime, formatMoney, formatNumber, getLocale, getTimeZone,
  setLocalePreference, setTimeZonePreference, timeZoneOptions
} from '../lib/international.js';
import { LANGUAGES, getLanguage, setLanguage, t } from '../lib/i18n.js';
import { Brand } from '../components/art.js';
import { Field, ScreenHeader } from '../components/ui.js';
import { useApp } from '../app/AppContext.js';

const LOCALES = ['en-US', 'en-GB', 'en-NG', 'en-GH', 'en-KE', 'en-ZA', 'en-IN', 'en-CA', 'en-AU', 'fr-FR', 'de-DE', 'es-ES', 'es-MX', 'pt-BR', 'it-IT', 'ar-EG', 'hi-IN', 'ja-JP', 'ko-KR', 'zh-CN', 'tr-TR', 'id-ID', 'sw-KE'];

export const SettingsScreen: React.FC = () => {
  const { user, bumpPrefs, toast, signOutUser } = useApp();
  const [reset, setReset] = useState(false);
  const locale = getLocale();
  const zone = getTimeZone();
  const localeOptions = LOCALES.includes(locale) ? LOCALES : [locale, ...LOCALES];
  const sample = formatMoney(1234.5, 'USD', locale);
  void currencyDigits;

  return (
    <div className="page">
      <ScreenHeader back="#/account" title={t('account.settings')} />
      <div className="stack">
        <section className="card stack">
          <h2 className="section-title">Language and region</h2>
          <Field label="Language"><select className="select" value={getLanguage()} onChange={e => { setLanguage(e.target.value); bumpPrefs(); }}>{LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</select></Field>
          <p className="faint small">More languages can be added by translating one catalogue file (src/lib/i18n.ts). Only English is available today.</p>
          <Field label="Number and date format" hint={`Detected from your browser: ${detectLocale()}`}>
            <select className="select" value={locale} onChange={e => { setLocalePreference(e.target.value); bumpPrefs(); }}>{localeOptions.map(l => <option key={l} value={l}>{l}</option>)}</select>
          </Field>
          <Field label="Time zone" hint={`Detected: ${detectTimeZone()}. Order deadlines are shown in this zone.`}>
            <select className="select" value={zone} onChange={e => { setTimeZonePreference(e.target.value); bumpPrefs(); }}>{timeZoneOptions().map(z => <option key={z} value={z}>{z}</option>)}</select>
          </Field>
          <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => { setLocalePreference(null); setTimeZonePreference(null); bumpPrefs(); toast('Using your device settings.'); }}>Use my device settings</button>
          <div className="notice">Preview: {formatDateTime(Date.now())}<br />{formatNumber(1234567.891, locale, 2)} · {sample.text} {sample.code}<br />Prices are never converted between currencies.</div>
        </section>
        <section className="card stack">
          <h2 className="section-title">Account</h2>
          <p className="muted small">Signed in as {user?.email}</p>
          <button className="btn btn-ghost" disabled={reset} onClick={async () => {
            setReset(true);
            try { await sendPasswordResetEmail(auth, user?.email ?? ''); toast('Password reset email sent.'); } catch { toast('Could not send the email. Try again later.', 'error'); } finally { setReset(false); }
          }}>Send password reset email</button>
          <button className="btn btn-ghost" onClick={() => void signOutUser()}>{t('common.signOut')}</button>
        </section>
        <section className="card stack">
          <h2 className="section-title">Privacy</h2>
          <p className="muted small">GameMarket collects your email, display name, country and what you choose to publish. It does not collect phone numbers, ID documents or payment details. Your email is never shown publicly. Language, region and time-zone choices are saved only in this browser.</p>
        </section>
      </div>
    </div>
  );
};

const FAQ: [string, string][] = [
  ['How do orders work?', 'Open a service and send a request describing what you need. The provider accepts (and sets a deadline) or declines. They start the work, deliver it, and you confirm. Each step is recorded with a time.'],
  ['Does GameMarket handle payments?', 'No. This version has no wallet, escrow, payouts or checkout. An order is a record of the request, not proof of payment. Agree any payment directly with the provider and be careful. Never share passwords or game accounts.'],
  ['What does the Verified badge mean?', 'It appears only after a GameMarket administrator reviews a provider’s evidence and approves it. It is not a guarantee of quality or a payment guarantee. Providers without it are not necessarily untrustworthy.'],
  ['Who can leave reviews?', 'Only the buyer of a completed order, once per order. Ratings come only from those reviews and nobody can edit them.'],
  ['Can I offer services from any country?', 'Yes. Complete your provider profile in Seller Studio (country, individual or business, policy acceptance) and publish. Prices are shown in your own currency with its code.'],
  ['How do I report a problem?', 'Use “Report” on a service or a member profile. Administrators review reports and can remove listings or restrict accounts. Every decision is logged.'],
  ['Why can’t I sort by price?', 'Listings use different currencies and GameMarket does not convert between them, so a price sort would be misleading.']
];

export const HelpScreen: React.FC = () => (
  <div className="page">
    <ScreenHeader back="#/account" title={t('account.help')} />
    <div className="card faq">
      {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
    </div>
    <p className="faint small" style={{ marginTop: 14 }}>Still stuck? Use “Report” on the item involved so an administrator can look at it.</p>
  </div>
);

export const AboutScreen: React.FC = () => (
  <div className="page">
    <ScreenHeader back="#/account" title={t('account.about')} />
    <div className="stack">
      <div className="card stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <Brand /><p className="muted">{t('app.pitch')}. Coaching, graphics and design, video editing, tournaments and events, and community services from providers around the world.</p>
        <span className="pill">Version 2.0 release candidate</span>
      </div>
      <div className="card stack">
        <h2 className="section-title">What GameMarket is not</h2>
        <p className="muted small">GameMarket is a services marketplace only. It is not a game launcher, an emulator, a wallet or a betting product. It does not process payments in this release.</p>
      </div>
    </div>
  </div>
);
