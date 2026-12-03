import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from '../lib/firebase.js';
import { isAdminUser } from '../lib/adminService.js';
import {
  describeError, getMyRestriction, getPublicProfile, getVerification, listMyConversations, listMyOrders, listMyServices
} from '../lib/marketplaceService.js';
import { isConversationUnread, orderNeedsAction } from '../lib/marketplaceValidation.js';
import type { Conversation, Listing, Order, PublicProfile, Restriction } from '../types.js';

const STALE_MS = 60_000;

export interface Notification { id: string; text: string; href: string; at: unknown; kind: 'order' | 'message' }

interface Loadable<T> { items: T[]; loading: boolean; error: string; load: (force?: boolean) => Promise<void> }

export interface AppState {
  user: User | null;
  authReady: boolean;
  profile: PublicProfile | null;
  profileChecked: boolean;
  verified: boolean;
  isAdmin: boolean;
  restriction: Restriction | null;
  refreshSession: () => Promise<void>;
  signOutUser: () => Promise<void>;
  toast: (message: string, kind?: 'info' | 'error') => void;
  toastState: { message: string; kind: 'info' | 'error' } | null;
  orders: Loadable<Order>;
  conversations: Loadable<Conversation>;
  myServices: Loadable<Listing>;
  actionOrders: number;
  unreadMessages: number;
  notifications: Notification[];
  /** Incremented when language, locale or time-zone preferences change so the UI re-renders. */
  prefsVersion: number;
  bumpPrefs: () => void;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = (): AppState => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>.');
  return v;
};

function useLoadable<T>(fetcher: () => Promise<T[]>, enabled: boolean): Loadable<T> {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const at = useRef(0);
  const request = useRef(0);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  useEffect(() => { if (!enabled) { setItems([]); setError(''); at.current = 0; request.current++; } }, [enabled]);
  const load = useCallback(async (force = false) => {
    if (!enabled) return;
    if (!force && at.current && Date.now() - at.current < STALE_MS) return;
    const mine = ++request.current;
    setLoading(true); setError('');
    try {
      const rows = await fetchRef.current();
      if (mine !== request.current) return;
      setItems(rows); at.current = Date.now();
    } catch (e) {
      if (mine === request.current) setError(describeError(e));
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [enabled]);
  return { items, loading, error, load };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [profileChecked, setProfileChecked] = useState(false);
  const [verified, setVerified] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [restriction, setRestriction] = useState<Restriction | null>(null);
  const [toastState, setToastState] = useState<AppState['toastState']>(null);
  const [prefsVersion, setPrefsVersion] = useState(0);
  const timer = useRef<number | undefined>(undefined);

  const toast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToastState({ message, kind });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastState(null), 4200);
  }, []);
  const bumpPrefs = useCallback(() => setPrefsVersion(v => v + 1), []);

  const uid = user?.uid ?? '';
  const sessionRequest = useRef(0);
  const loadSession = useCallback(async (u: User) => {
    const mine = ++sessionRequest.current;
    try {
      const [p, admin, restricted, isVerified] = await Promise.all([
        getPublicProfile(u.uid), isAdminUser(u), getMyRestriction().catch(() => null), getVerification(u.uid).then(Boolean).catch(() => false)
      ]);
      if (mine !== sessionRequest.current || auth.currentUser?.uid !== u.uid) return;
      setProfile(p); setIsAdmin(admin); setRestriction(restricted); setVerified(isVerified);
    } catch (e) {
      toast(describeError(e, 'Could not load your profile.'), 'error');
    } finally {
      if (mine === sessionRequest.current) setProfileChecked(true);
    }
  }, [toast]);

  useEffect(() => onAuthStateChanged(auth, u => {
    setUser(u); setAuthReady(true); setProfileChecked(false);
    if (!u) { sessionRequest.current++; setProfile(null); setIsAdmin(false); setRestriction(null); setVerified(false); setProfileChecked(true); return; }
    void loadSession(u);
  }), [loadSession]);

  const refreshSession = useCallback(async () => { if (auth.currentUser) await loadSession(auth.currentUser); }, [loadSession]);
  const signOutUser = useCallback(async () => { await signOut(auth); window.location.hash = '/welcome'; }, []);

  const orders = useLoadable<Order>(listMyOrders, Boolean(user));
  const conversations = useLoadable<Conversation>(listMyConversations, Boolean(user));
  const myServices = useLoadable<Listing>(listMyServices, Boolean(user));

  // Warm the two lists that drive the nav badges once per sign-in (2-3 bounded reads).
  const { load: loadOrders } = orders;
  const { load: loadConversations } = conversations;
  useEffect(() => { if (uid) { void loadOrders(); void loadConversations(); } }, [uid, loadOrders, loadConversations]);

  const actionOrders = useMemo(() => orders.items.filter(o => orderNeedsAction(o, uid)).length, [orders.items, uid]);
  const unreadMessages = useMemo(() => conversations.items.filter(c => isConversationUnread(c, uid)).length, [conversations.items, uid]);
  const notifications = useMemo<Notification[]>(() => {
    const list: Notification[] = [];
    for (const o of orders.items) if (orderNeedsAction(o, uid)) {
      list.push({ id: `o_${o.id}`, kind: 'order', at: o.updatedAt, href: `#/orders/${encodeURIComponent(o.id)}`,
        text: o.sellerId === uid ? `Order "${o.serviceTitle}" is waiting for you` : `"${o.serviceTitle}" was delivered. Review it and confirm.` });
    }
    for (const c of conversations.items) if (isConversationUnread(c, uid)) {
      const other = c.participantIds.find(p => p !== uid) ?? '';
      list.push({ id: `c_${c.id}`, kind: 'message', at: c.updatedAt, href: `#/messages/${encodeURIComponent(c.id)}`, text: `New message from ${c.participantNames?.[other] ?? 'a member'}` });
    }
    return list;
  }, [orders.items, conversations.items, uid]);

  const value: AppState = {
    user, authReady, profile, profileChecked, verified, isAdmin, restriction, refreshSession, signOutUser,
    toast, toastState, orders, conversations, myServices, actionOrders, unreadMessages, notifications, prefsVersion, bumpPrefs
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
