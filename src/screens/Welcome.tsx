import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Logo, WelcomeArt } from '../components/art.js';
import { t } from '../lib/i18n.js';
import { go } from '../app/useRoute.js';
import { useApp } from '../app/AppContext.js';

export const WelcomeScreen: React.FC = () => {
  const { user } = useApp();
  return (
    <div className="welcome">
      <div className="welcome-art"><WelcomeArt /></div>
      <div className="welcome-inner">
        <Logo className="welcome-logo" />
        <div className="wordmark">Game<i>Market</i></div>
        <h2>{t('app.tagline')}</h2>
        <p className="muted">{t('app.pitch')}</p>
        <div className="spacer" />
        <div className="welcome-actions">
          {user ? (
            <button className="btn btn-primary btn-block" onClick={() => go('#/home')}>{t('home.explore')} <ArrowRight size={18} /></button>
          ) : (
            <>
              <a className="btn btn-primary btn-block" href="#/auth/register">{t('welcome.getStarted')} <ArrowRight size={18} /></a>
              <a className="btn btn-ghost btn-block" href="#/auth">{t('welcome.signIn')}</a>
              <a className="link" style={{ alignSelf: 'center' }} href="#/home">{t('welcome.browse')}</a>
            </>
          )}
        </div>
        <p className="faint small" style={{ marginTop: 8 }}>{t('notice.noPayments')}</p>
      </div>
    </div>
  );
};
