/**
 * Moderation data access. All of these operations are authorised by Firestore
 * Security Rules using the trusted custom claim `admin: true`. The UI only uses
 * `isAdminUser` to decide whether to show the admin screen; it grants nothing.
 */
import {
  collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp,
  startAfter, where, writeBatch, type DocumentData, type QueryDocumentSnapshot
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db } from './firebase.js';
import type {
  Listing, ModerationLogEntry, Order, ProviderVerification, PublicProfile, Report, ReportStatus,
  Restriction, VerificationRequest, VerificationRequestStatus
} from '../types.js';
import { canAdminResolveOrder, validateOrderResolution, validateRestrictionReason, LIMITS } from './marketplaceValidation.js';
import { getPublicProfile, getService } from './marketplaceService.js';
import { toMillis } from './international.js';

export async function isAdminUser(user: User): Promise<boolean> {
  try {
    const token = await user.getIdTokenResult();
    return token.claims.admin === true;
  } catch {
    return false;
  }
}

function requireAdminUser() {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  return user;
}

export interface ReportPage {
  items: Report[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function listReports(status: ReportStatus | 'all', cursor?: QueryDocumentSnapshot<DocumentData> | null, pageSize = 20): Promise<ReportPage> {
  requireAdminUser();
  const constraints = [
    ...(status === 'all' ? [] : [where('status', '==', status)]),
    orderBy('createdAt', 'desc'),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(pageSize)
  ];
  const snap = await getDocs(query(collection(db, 'reports'), ...constraints));
  return {
    items: snap.docs.map(d => ({ id: d.id, ...d.data() } as Report)),
    cursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : cursor ?? null,
    hasMore: snap.docs.length === pageSize
  };
}

export interface ReportTarget {
  service?: Listing | null;
  profile?: PublicProfile | null;
  /** The account that would be restricted for this report. */
  accountId?: string;
  restricted?: boolean;
}

/** Loads what a report points at so an admin can review it (1–3 reads). */
export async function loadReportTarget(report: Report): Promise<ReportTarget> {
  requireAdminUser();
  if (report.targetType === 'service') {
    const service = await getService(report.targetId);
    const accountId = service?.sellerId;
    return { service, accountId, restricted: accountId ? await isRestricted(accountId) : false };
  }
  const profile = await getPublicProfile(report.targetId);
  return { profile, accountId: report.targetId, restricted: await isRestricted(report.targetId) };
}

async function isRestricted(uid: string): Promise<boolean> {
  return (await getDoc(doc(db, 'restrictions', uid))).exists();
}

export async function getRestriction(uid: string): Promise<Restriction | null> {
  requireAdminUser();
  const snap = await getDoc(doc(db, 'restrictions', uid));
  return snap.exists() ? ({ uid, ...snap.data() } as Restriction) : null;
}

export type ModerationAction =
  | { type: 'dismiss' }
  | { type: 'reviewed' }
  | { type: 'remove_listing' }
  | { type: 'restore_listing' }
  | { type: 'restrict_account'; accountId: string; reason: string }
  | { type: 'lift_restriction'; accountId: string };

/**
 * Applies a moderation decision and records it on the report in ONE atomic batch.
 * The decision note is stored on the report (`resolution`, `reviewedBy`, `updatedAt`).
 */
export async function applyModeration(report: Report, action: ModerationAction, note: string) {
  const admin = requireAdminUser();
  const resolution = note.trim();
  if (resolution.length > LIMITS.resolution.max) throw new Error('Decision note must be 500 characters or fewer.');
  const batch = writeBatch(db);
  let status: ReportStatus = 'reviewed';

  switch (action.type) {
    case 'dismiss':
      status = 'dismissed';
      break;
    case 'reviewed':
      status = 'reviewed';
      break;
    case 'remove_listing':
      if (report.targetType !== 'service') throw new Error('Only service reports can remove a listing.');
      batch.update(doc(db, 'services', report.targetId), {
        status: 'removed', moderationNote: resolution.slice(0, 500), updatedAt: serverTimestamp()
      });
      status = 'actioned';
      break;
    case 'restore_listing':
      if (report.targetType !== 'service') throw new Error('Only service reports can restore a listing.');
      batch.update(doc(db, 'services', report.targetId), {
        status: 'paused', moderationNote: resolution.slice(0, 500), updatedAt: serverTimestamp()
      });
      status = 'reviewed';
      break;
    case 'restrict_account': {
      const check = validateRestrictionReason(action.reason);
      if (!check.isValid) throw new Error(check.errors.join(' '));
      if (action.accountId === admin.uid) throw new Error('You cannot restrict your own account.');
      if (!(await isRestricted(action.accountId))) {
        batch.set(doc(db, 'restrictions', action.accountId), {
          reason: action.reason.trim(), restrictedBy: admin.uid, createdAt: serverTimestamp()
        });
      }
      batch.set(doc(db, 'restriction_statuses', action.accountId), {
        restricted: true, updatedAt: serverTimestamp()
      });
      status = 'actioned';
      break;
    }
    case 'lift_restriction':
      batch.delete(doc(db, 'restrictions', action.accountId));
      batch.delete(doc(db, 'restriction_statuses', action.accountId));
      status = 'reviewed';
      break;
  }

  batch.update(doc(db, 'reports', report.id), {
    status, resolution, reviewedBy: admin.uid, updatedAt: serverTimestamp()
  });
  appendLog(batch, admin.uid, `report_${action.type}`, report.targetType, report.targetId, resolution);
  await batch.commit();
  return status;
}

/** Adds an append-only audit record to a batch (rules: admin create only, never update/delete). */
function appendLog(batch: ReturnType<typeof writeBatch>, adminId: string, action: string, targetType: string, targetId: string, note: string) {
  batch.set(doc(collection(db, 'moderation_log')), {
    action, targetType, targetId: targetId.slice(0, 128), adminId, note: note.slice(0, 500), createdAt: serverTimestamp()
  });
}

export async function listModerationLog(pageSize = 30): Promise<ModerationLogEntry[]> {
  requireAdminUser();
  const snap = await getDocs(query(collection(db, 'moderation_log'), orderBy('createdAt', 'desc'), limit(pageSize)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as ModerationLogEntry));
}

/* ------------------------------------------------------------------ */
/* Provider verification (manual, administrator-decided)                */
/* ------------------------------------------------------------------ */

export async function listVerificationRequests(status: VerificationRequestStatus, pageSize = 30): Promise<VerificationRequest[]> {
  requireAdminUser();
  const snap = await getDocs(query(collection(db, 'verification_requests'), where('status', '==', status), orderBy('createdAt', 'desc'), limit(pageSize)));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() } as VerificationRequest));
}

/** Approve (writes the verified record) or reject a request, with an audit entry, in one batch. */
export async function decideVerification(request: VerificationRequest, approve: boolean, note: string) {
  const admin = requireAdminUser();
  const decisionNote = note.trim();
  if (decisionNote.length > LIMITS.resolution.max) throw new Error('Decision note must be 500 characters or fewer.');
  if (request.status !== 'pending') throw new Error('This request has already been decided.');
  const batch = writeBatch(db);
  batch.update(doc(db, 'verification_requests', request.uid), {
    status: approve ? 'approved' : 'rejected', decisionNote, decidedBy: admin.uid, updatedAt: serverTimestamp()
  });
  if (approve) {
    batch.set(doc(db, 'provider_verifications', request.uid), {
      // The decision note stays on the (private) request; this record is publicly readable.
      status: 'verified', verifiedBy: admin.uid, verifiedAt: serverTimestamp()
    });
  }
  appendLog(batch, admin.uid, approve ? 'verification_approved' : 'verification_rejected', 'user', request.uid, decisionNote);
  await batch.commit();
}

export async function revokeVerification(uid: string, note: string) {
  const admin = requireAdminUser();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'provider_verifications', uid));
  // The request moves to `revoked` so the provider can apply again (and the admin sees why).
  batch.update(doc(db, 'verification_requests', uid), { status: 'revoked', decisionNote: note.trim().slice(0, LIMITS.resolution.max), decidedBy: admin.uid, updatedAt: serverTimestamp() });
  appendLog(batch, admin.uid, 'verification_revoked', 'user', uid, note.trim());
  await batch.commit();
}

export type { ProviderVerification };

/* ------------------------------------------------------------------ */
/* Restricted accounts & existing-order resolution                     */
/* ------------------------------------------------------------------ */

export async function listRestrictedAccounts(pageSize = 50): Promise<Restriction[]> {
  requireAdminUser();
  const snap = await getDocs(query(collection(db, 'restrictions'), orderBy('createdAt', 'desc'), limit(pageSize)));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() } as Restriction));
}

export async function liftAccountRestriction(accountId: string, note: string) {
  const admin = requireAdminUser();
  const cleanNote = note.trim().slice(0, LIMITS.resolution.max);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'restrictions', accountId));
  batch.delete(doc(db, 'restriction_statuses', accountId));
  appendLog(batch, admin.uid, 'lift_restriction', 'user', accountId, cleanNote || 'Restriction lifted');
  await batch.commit();
}

/** Bounded lookup of orders where an account is provider or buyer (uses existing indexes). */
export async function listOrdersForAccount(accountId: string, pageSize = 50): Promise<Order[]> {
  requireAdminUser();
  const [asSeller, asBuyer] = await Promise.all([
    getDocs(query(collection(db, 'orders'), where('sellerId', '==', accountId), orderBy('createdAt', 'desc'), limit(pageSize))),
    getDocs(query(collection(db, 'orders'), where('buyerId', '==', accountId), orderBy('createdAt', 'desc'), limit(pageSize)))
  ]);
  const merged = new Map<string, Order>();
  [...asSeller.docs, ...asBuyer.docs].forEach(d => merged.set(d.id, { id: d.id, ...d.data() } as Order));
  return [...merged.values()].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

/** Cancels a non-terminal order as administrator (e.g. restricted provider) with an audit log entry. */
export async function resolveOrderByAdmin(order: Order, note: string) {
  const admin = requireAdminUser();
  if (!canAdminResolveOrder(order.status)) {
    throw new Error('Only non-terminal orders can be resolved.');
  }
  const check = validateOrderResolution(note);
  if (!check.isValid) throw new Error(check.errors.join(' '));
  const resolutionNote = note.trim();
  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', order.id), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
    cancelledAt: serverTimestamp(),
    resolvedBy: admin.uid,
    resolutionNote
  });
  appendLog(batch, admin.uid, 'order_admin_cancelled', 'order', order.id, resolutionNote);
  await batch.commit();
}
