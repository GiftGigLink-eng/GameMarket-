import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  applyModeration, decideVerification, liftAccountRestriction, listModerationLog, listOrdersForAccount,
  listReports, listRestrictedAccounts, listVerificationRequests, loadReportTarget, resolveOrderByAdmin,
  revokeVerification, type ModerationAction, type ReportTarget
} from '../lib/adminService.js';
import { describeError } from '../lib/marketplaceService.js';
import { canAdminResolveOrder, validateOrderResolution } from '../lib/marketplaceValidation.js';
import { formatDateTime, countryName } from '../lib/international.js';
import type { ModerationLogEntry, Order, Report, ReportStatus, Restriction, VerificationRequest } from '../types.js';
import { EmptyState, ErrorBox, ScreenHeader, Skeletons, StatusPill } from '../components/ui.js';
import { orderHref, serviceHref } from '../lib/routes.js';
import { useApp } from '../app/AppContext.js';

type Tab = 'reports' | 'restricted' | 'verification' | 'log';

const ReportCard: React.FC<{ report: Report; onDone: () => void }> = ({ report, onDone }) => {
  const { toast } = useApp();
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void loadReportTarget(report).then(setTarget).catch(e => setError(describeError(e))); }, [report]);
  const act = async (action: ModerationAction) => {
    setBusy(true); setError('');
    try { await applyModeration(report, action, note); toast('Decision recorded.'); onDone(); }
    catch (e) { setError(describeError(e)); } finally { setBusy(false); }
  };
  const open = report.status === 'open';
  return (
    <article className="card stack">
      <div className="row between"><strong>{report.reason}</strong><span className="pill">{report.status}</span></div>
      <p className="muted small">{report.targetType === 'service' ? 'Listing' : 'Member'} · {report.targetId}</p>
      {report.details && <p className="small">{report.details}</p>}
      {target?.service && <p className="small"><a className="link" href={serviceHref(report.targetId)}>{target.service.title}</a> · status {target.service.status}</p>}
      {target?.profile && <p className="small">{target.profile.displayName}</p>}
      {target?.restricted && <p className="small error">This account is currently restricted. Check the Restricted tab to resolve any open orders.</p>}
      <p className="faint small">Reported {formatDateTime(report.createdAt)}</p>
      {open && (
        <>
          <textarea className="textarea" placeholder="Decision note (kept in the audit log)" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
          <div className="row wrap">
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act({ type: 'dismiss' })}>Dismiss</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act({ type: 'reviewed' })}>Mark reviewed</button>
            {target?.service && target.service.status !== 'removed' && <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => void act({ type: 'remove_listing' })}>Remove listing</button>}
            {target?.accountId && !target.restricted && <button className="btn btn-danger btn-sm" disabled={busy || note.trim().length < 3} onClick={() => void act({ type: 'restrict_account', accountId: target.accountId as string, reason: note.trim() })}>Restrict account</button>}
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  );
};

const ReportsTab: React.FC = () => {
  const [status, setStatus] = useState<ReportStatus | 'all'>('open');
  const [items, setItems] = useState<Report[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setItems(null); setError(''); listReports(status).then(p => setItems(p.items)).catch(e => setError(describeError(e))); }, [status]);
  useEffect(load, [load]);
  return (
    <div className="stack">
      <select className="select" value={status} onChange={e => setStatus(e.target.value as ReportStatus | 'all')} aria-label="Report status">
        {['open', 'reviewed', 'actioned', 'dismissed', 'all'].map(s => <option key={s}>{s}</option>)}
      </select>
      {error ? <ErrorBox message={error} onRetry={load} /> : !items ? <Skeletons /> : items.length === 0
        ? <EmptyState icon={<ShieldAlert />} title="No reports here" body="Nothing matches this filter." />
        : items.map(r => <ReportCard key={r.id} report={r} onDone={load} />)}
    </div>
  );
};

const RestrictedCard: React.FC<{ item: Restriction; onChanged: () => void }> = ({ item, onChanged }) => {
  const { toast } = useApp();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const loadOrders = useCallback(async () => {
    setError('');
    try { setOrders(await listOrdersForAccount(item.uid)); }
    catch (e) { setError(describeError(e)); }
  }, [item.uid]);

  const resolve = async (o: Order) => {
    setBusyId(o.id); setError('');
    try {
      await resolveOrderByAdmin(o, note);
      toast('Order cancelled and logged.');
      await loadOrders();
    } catch (e) { setError(describeError(e)); }
    finally { setBusyId(''); }
  };

  const lift = async () => {
    setBusyId('lift'); setError('');
    try {
      await liftAccountRestriction(item.uid, note);
      toast('Restriction lifted.');
      onChanged();
    } catch (e) { setError(describeError(e)); }
    finally { setBusyId(''); }
  };

  const openOrders = (orders ?? []).filter(o => canAdminResolveOrder(o.status));
  const noteOk = validateOrderResolution(note).isValid;

  return (
    <article className="card stack">
      <div className="row between"><strong>Account {item.uid}</strong><span className="pill danger">Restricted</span></div>
      <p className="small">{item.reason}</p>
      <p className="faint small">Restricted {formatDateTime(item.createdAt)}</p>
      <textarea className="textarea" placeholder="Resolution / audit note (3–500 chars)" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
      <div className="row wrap">
        <button className="btn btn-ghost btn-sm" disabled={Boolean(busyId)} onClick={() => void loadOrders()}>
          {orders === null ? 'Check orders' : 'Refresh orders'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={Boolean(busyId)} onClick={() => void lift()}>
          Lift restriction
        </button>
      </div>
      {orders !== null && (
        openOrders.length === 0 ? (
          <p className="faint small">No unresolved orders for this account ({orders.length} historical).</p>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small"><b>Unresolved orders ({openOrders.length})</b> — enter a note above to cancel a stuck order:</p>
            {openOrders.map(o => (
              <div key={o.id} className="list-item" style={{ alignItems: 'center' }}>
                <div className="grow">
                  <a className="small" href={orderHref(o.id)}><b>{o.serviceTitle}</b></a>
                  <div className="faint small">
                    {o.sellerId === item.uid ? `Provider (${o.sellerName}) -> Buyer (${o.buyerName})` : `Buyer (${o.buyerName}) -> Provider (${o.sellerName})`}
                  </div>
                </div>
                <StatusPill status={o.status} />
                <button className="btn btn-danger btn-sm" disabled={Boolean(busyId) || !noteOk} onClick={() => void resolve(o)}>
                  {busyId === o.id ? 'Cancelling…' : 'Cancel order'}
                </button>
              </div>
            ))}
          </div>
        )
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  );
};

const RestrictedTab: React.FC = () => {
  const [items, setItems] = useState<Restriction[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setItems(null); setError('');
    listRestrictedAccounts().then(setItems).catch(e => setError(describeError(e)));
  }, []);
  useEffect(load, [load]);
  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!items) return <Skeletons />;
  if (!items.length) return <EmptyState icon={<ShieldAlert />} title="No restricted accounts" body="Accounts restricted from reports appear here alongside any open orders needing resolution." />;
  return <div className="stack">{items.map(r => <RestrictedCard key={r.uid} item={r} onChanged={load} />)}</div>;
};

const VerificationCard: React.FC<{ request: VerificationRequest; onDone: () => void }> = ({ request, onDone }) => {
  const { toast } = useApp();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const decide = async (approve: boolean) => {
    setBusy(true); setError('');
    try { await decideVerification(request, approve, note); toast(approve ? 'Provider verified.' : 'Request rejected.'); onDone(); }
    catch (e) { setError(describeError(e)); } finally { setBusy(false); }
  };
  const revoke = async () => {
    setBusy(true); setError('');
    try { await revokeVerification(request.uid, note); toast('Verification revoked.'); onDone(); }
    catch (e) { setError(describeError(e)); } finally { setBusy(false); }
  };
  return (
    <article className="card stack">
      <div className="row between"><strong>{request.displayName}</strong><span className="pill">{request.status}</span></div>
      <p className="muted small">{request.providerType} · {countryName(request.country)}</p>
      <p className="small">{request.note}</p>
      <p className="faint small">Submitted {formatDateTime(request.createdAt)}. Verification is a manual administrator decision: GameMarket checks the evidence the provider describes, outside the app.</p>
      <textarea className="textarea" placeholder="Decision note (optional)" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
      <div className="row wrap">
        {request.status === 'pending' && <>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void decide(true)}>Approve — mark verified</button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void decide(false)}>Reject</button>
        </>}
        {request.status === 'approved' && <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => void revoke()}>Revoke verification</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  );
};

const VerificationTab: React.FC = () => {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | 'revoked'>('pending');
  const [items, setItems] = useState<VerificationRequest[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setItems(null); setError(''); listVerificationRequests(status).then(setItems).catch(e => setError(describeError(e))); }, [status]);
  useEffect(load, [load]);
  return (
    <div className="stack">
      <select className="select" value={status} onChange={e => setStatus(e.target.value as 'pending' | 'approved' | 'rejected' | 'revoked')} aria-label="Request status">
        {['pending', 'approved', 'rejected', 'revoked'].map(s => <option key={s}>{s}</option>)}
      </select>
      {error ? <ErrorBox message={error} onRetry={load} /> : !items ? <Skeletons /> : items.length === 0
        ? <EmptyState icon={<ShieldAlert />} title="No requests" body="No provider verification requests match this filter." />
        : items.map(r => <VerificationCard key={r.uid} request={r} onDone={load} />)}
    </div>
  );
};

const LogTab: React.FC = () => {
  const [items, setItems] = useState<ModerationLogEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { listModerationLog().then(setItems).catch(e => setError(describeError(e))); }, []);
  if (error) return <ErrorBox message={error} />;
  if (!items) return <Skeletons />;
  if (!items.length) return <EmptyState icon={<ShieldAlert />} title="Audit log is empty" body="Administrator decisions will appear here." />;
  return <div className="stack">{items.map(e => (
    <div key={e.id} className="card tight">
      <strong className="small">{e.action}</strong> <span className="faint small">· {e.targetType} {e.targetId}</span>
      {e.note && <p className="small">{e.note}</p>}
      <p className="faint small">{formatDateTime(e.createdAt)}</p>
    </div>
  ))}</div>;
};

export const AdminScreen: React.FC = () => {
  const { isAdmin } = useApp();
  const [tab, setTab] = useState<Tab>('reports');
  if (!isAdmin) return <div className="page"><ScreenHeader back="#/account" title="Admin" /><EmptyState icon={<ShieldAlert />} title="Administrators only" body="This area is available only to accounts holding the administrator claim." /></div>;
  return (
    <div className="page">
      <ScreenHeader back="#/account" title="Admin" />
      <div className="stack">
        <div className="tabs" role="tablist">
          {(['reports', 'restricted', 'verification', 'log'] as Tab[]).map(x => <button key={x} role="tab" aria-selected={tab === x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>{x === 'log' ? 'Audit log' : x[0].toUpperCase() + x.slice(1)}</button>)}
        </div>
        {tab === 'reports' ? <ReportsTab /> : tab === 'restricted' ? <RestrictedTab /> : tab === 'verification' ? <VerificationTab /> : <LogTab />}
      </div>
    </div>
  );
};
