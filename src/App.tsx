import React, { useEffect } from 'react';
import { AppProvider, useApp } from './app/AppContext.js';
import { useRoute } from './app/useRoute.js';
import { PROTECTED } from './lib/routes.js';
import { readStored, writeStored } from './lib/storage.js';
import { Nav } from './components/Nav.js';
import { Spinner } from './components/ui.js';
import { WelcomeScreen } from './screens/Welcome.js';
import { AuthScreen, SignInGate } from './screens/Auth.js';
import { HomeScreen } from './screens/Home.js';
import { MarketplaceScreen } from './screens/Marketplace.js';
import { ServiceScreen } from './screens/Service.js';
import { ProviderScreen } from './screens/Provider.js';
import { OrdersScreen, OrderDetailScreen } from './screens/Orders.js';
import { MessagesScreen, ConversationScreen } from './screens/Messages.js';
import { AccountScreen, ReviewsScreen } from './screens/Account.js';
import { StudioScreen, ListingsScreen, ServiceFormScreen } from './screens/Studio.js';
import { SettingsScreen, HelpScreen, AboutScreen } from './screens/Info.js';
import { AdminScreen } from './screens/Admin.js';

const SEEN_KEY = 'gm_seen_welcome';

function Shell() {
  const route = useRoute();
  const { user, authReady, toastState } = useApp();

  // First-time visitors with no deep link land on the welcome screen.
  useEffect(() => {
    if (!window.location.hash && !readStored(SEEN_KEY)) window.location.hash = '/welcome';
  }, []);
  useEffect(() => { if (route.name !== 'welcome') writeStored(SEEN_KEY, '1'); }, [route.name]);

  const chromeless = route.name === 'welcome' || route.name === 'auth';
  let screen: React.ReactNode;
  if (!authReady && PROTECTED.includes(route.name)) screen = <div className="page"><Spinner /></div>;
  else if (!user && PROTECTED.includes(route.name)) screen = <SignInGate />;
  else {
    switch (route.name) {
      case 'welcome': screen = <WelcomeScreen />; break;
      case 'auth': screen = <AuthScreen mode={route.mode} />; break;
      case 'home': screen = <HomeScreen />; break;
      case 'marketplace': screen = <MarketplaceScreen route={route} />; break;
      case 'service': screen = <ServiceScreen id={route.id} />; break;
      case 'provider': screen = <ProviderScreen uid={route.uid} />; break;
      case 'orders': screen = <OrdersScreen tab={route.tab} />; break;
      case 'order': screen = <OrderDetailScreen id={route.id} />; break;
      case 'messages': screen = <MessagesScreen />; break;
      case 'conversation': screen = <ConversationScreen id={route.id} />; break;
      case 'account': screen = <AccountScreen />; break;
      case 'reviews': screen = <ReviewsScreen />; break;
      case 'listings': screen = <ListingsScreen />; break;
      case 'studio': screen = <StudioScreen />; break;
      case 'studio-new': screen = <ServiceFormScreen />; break;
      case 'studio-edit': screen = <ServiceFormScreen id={route.id} />; break;
      case 'settings': screen = <SettingsScreen />; break;
      case 'help': screen = <HelpScreen />; break;
      case 'about': screen = <AboutScreen />; break;
      case 'admin': screen = <AdminScreen />; break;
    }
  }
  return (
    <div className="app">
      {!chromeless && <Nav route={route} />}
      <main id="main">{screen}</main>
      {toastState && <div className={`toast ${toastState.kind}`} role="status" aria-live="polite">{toastState.message}</div>}
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
