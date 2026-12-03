import React, { useState } from 'react';
import { ArrowLeft, LoaderCircle, Lock, Mail, UserRound } from 'lucide-react';
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../lib/firebase.js';
import { ensurePublicProfile } from '../lib/marketplaceService.js';
import { countryOptions, detectLocale } from '../lib/international.js';
import { Logo } from '../components/art.js';
import { Field } from '../components/ui.js';
import { go } from '../app/useRoute.js';
import { useApp } from '../app/AppContext.js';

const FRIENDLY: Record<string, string> = {
  'auth/email-already-in-use': 'An account already uses this email. Sign in instead.',
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/wrong-password': 'Email or password is incorrect.',
  'auth/user-not-found': 'Email or password is incorrect.',
  'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/operation-not-allowed': 'Email/password sign-in is not enabled for this Firebase project yet. Enable it in Firebase Console > Authentication > Sign-in method.'
};

/** Best-effort default for the country picker from the browser language (e.g. en-NG -> NG). */
function guessCountry(): string {
  const region = detectLocale().split('-')[1]?.toUpperCase() ?? '';
  return countryOptions().some(c => c.code === region) ? region : '';
}

export const AuthScreen: React.FC<{ mode: 'signin' | 'register' }> = ({ mode: initial }) => {
  const { refreshSession } = useApp();
  const [mode, setMode] = useState<'signin' | 'register' | 'reset'>(initial);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState(guessCountry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const countries = React.useMemo(() => countryOptions(), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      if (!isFirebaseConfigured()) throw new Error('Firebase is not configured yet. Check firebase-applet-config.json or your VITE_FIREBASE_* settings.');
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email.trim());
        setMessage('If an account exists for that email, a password reset message has been sent.');
        return;
      }
      if (mode === 'register') {
        if (name.trim().length < 2) throw new Error('Enter a display name with at least 2 characters.');
        if (!country) throw new Error('Choose your country. It helps people find providers near their region.');
        if (password.length < 8) throw new Error('Choose a password with at least 8 characters.');
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(credential.user, { displayName: name.trim().slice(0, 30) });
        await ensurePublicProfile(credential.user.uid, name.trim(), country);
      } else {
        const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
        await ensurePublicProfile(credential.user.uid, credential.user.displayName || credential.user.email?.split('@')[0] || 'Member');
      }
      await refreshSession();
      setPassword('');
      go('#/home');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      setError(FRIENDLY[code] || (err instanceof Error ? err.message : 'Authentication failed.'));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'register' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Welcome back';
  return (
    <div className="page" style={{ paddingBottom: 40 }}>
      <a className="icon-btn" href="#/welcome" aria-label="Back"><ArrowLeft size={22} /></a>
      <div className="stack" style={{ alignItems: 'stretch', marginTop: 6 }}>
        <div className="center stack" style={{ alignItems: 'center', gap: 8 }}>
          <Logo className="auth-logo" />
          <h1 className="screen-title">{title}</h1>
          <p className="muted small">One account to find services, work with providers and offer your own.</p>
        </div>
        <form className="form" onSubmit={submit} noValidate={false}>
          {mode === 'register' && (
            <>
              <Field label="Display name"><div className="search"><UserRound size={17} /><input required minLength={2} maxLength={30} autoComplete="nickname" value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></div></Field>
              <Field label="Country" hint="Shown on your profile. Pick where you are based.">
                <select className="select" required value={country} onChange={e => setCountry(e.target.value)}>
                  <option value="">Select your country</option>
                  {countries.map(c => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
                </select>
              </Field>
            </>
          )}
          <Field label="Email"><div className="search"><Mail size={17} /><input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></div></Field>
          {mode !== 'reset' && (
            <Field label="Password"><div className="search"><Lock size={17} /><input type="password" required minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} /></div></Field>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          {message && <p className="success-note" role="status">{message}</p>}
          <button className="btn btn-primary btn-block" disabled={busy} type="submit">
            {busy && <LoaderCircle className="spin" size={16} />}{busy ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'reset' ? 'Send reset email' : 'Sign in'}
          </button>
        </form>
        <div className="row between wrap">
          {mode === 'signin' ? (
            <><button className="link" type="button" onClick={() => setMode('register')}>Create an account</button><button className="link" type="button" onClick={() => setMode('reset')}>Forgot password?</button></>
          ) : (
            <button className="link" type="button" onClick={() => setMode('signin')}>Back to sign in</button>
          )}
        </div>
        <p className="faint small center">GameMarket never asks for phone numbers or payment details. Never share your password with a provider.</p>
      </div>
    </div>
  );
};

export const SignInGate: React.FC = () => (
  <div className="page">
    <div className="empty">
      <Lock />
      <h3>Sign in to continue</h3>
      <p className="small">You need a GameMarket account to see this screen.</p>
      <a className="btn btn-primary" href="#/auth">Sign in</a>
      <a className="link" href="#/auth/register">Create an account</a>
    </div>
  </div>
);
