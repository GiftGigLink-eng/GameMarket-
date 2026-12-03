import React, { useState } from 'react';
import { createReport, describeError } from '../lib/marketplaceService.js';
import type { ReportTargetType } from '../types.js';
import { Field, Sheet } from './ui.js';
import { useApp } from '../app/AppContext.js';

const REASONS = ['Misleading or fake listing', 'Scam or fraud', 'Inappropriate content', 'Harassment or abuse', 'Impersonation', 'Other'];

export const ReportSheet: React.FC<{ targetType: ReportTargetType; targetId: string; label: string; onClose: () => void }> = ({ targetType, targetId, label, onClose }) => {
  const { toast } = useApp();
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await createReport(targetType, targetId, reason, details); toast('Report sent. Thank you for helping keep GameMarket safe.'); onClose(); }
    catch (err) { setError(describeError(err)); } finally { setBusy(false); }
  };
  return (
    <Sheet title={`Report ${label}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Reason"><select className="select" value={reason} onChange={e => setReason(e.target.value)}>{REASONS.map(r => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Details (optional)" hint="Up to 1,000 characters. Do not include passwords or payment details."><textarea className="textarea" maxLength={1000} value={details} onChange={e => setDetails(e.target.value)} /></Field>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="faint small">Reports are reviewed by GameMarket administrators. You can report the same item only once.</p>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
      </form>
    </Sheet>
  );
};
