/**
 * Firestore Security Rules tests (Firebase Emulator).
 * Run with:  npm run test:rules   (needs Java 21+ and network access for firebase-tools)
 * Uses the demo project id so it can never touch production.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  Timestamp, addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, query, runTransaction,
  serverTimestamp, setDoc, updateDoc, where, writeBatch
} from 'firebase/firestore';

let env: RulesTestEnvironment;
const ALICE = 'alice'; // provider / listing owner
const BOB = 'bob';     // buyer
const CAROL = 'carol'; // unrelated member
const ADMIN = 'admin1';
const DAVE = 'dave';   // restricted by moderation

const db = (uid?: string, claims: Record<string, unknown> = {}) =>
  (uid ? env.authenticatedContext(uid, claims) : env.unauthenticatedContext()).firestore();
const adminDb = () => db(ADMIN, { admin: true });
const T = Timestamp.fromMillis(1_700_000_000_000);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gamemarket',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') }
  });
});
afterAll(async () => { await env?.cleanup(); });

const service = (over: Record<string, unknown> = {}) => ({
  sellerId: ALICE, sellerName: 'Alice', sellerCountry: 'NG', title: 'Esports logo design', description: 'A full esports logo package with three revisions included.',
  category: 'graphics_design', game: 'Valorant', pricingType: 'starting_at', priceAmount: 5000, currency: 'NGN', deliveryDays: 3, tags: ['logo'],
  highlights: ['3 revisions'], status: 'active', ratingCount: 0, ratingSum: 0, ratingAvg: 0, createdAt: T, updatedAt: T, ...over
});
const order = (status: string, over: Record<string, unknown> = {}) => ({
  serviceId: 'svc1', serviceTitle: 'Esports logo design', priceAmount: 5000, currency: 'NGN', pricingType: 'starting_at', deliveryDays: 3,
  buyerId: BOB, buyerName: 'Bob',
  sellerId: ALICE, sellerName: 'Alice', brief: 'I need a logo for my esports team.', status, createdAt: T, updatedAt: T, ...over
});
// A fully onboarded provider profile (country, type, policy acceptance).
const provider = (name: string, over: Record<string, unknown> = {}) => ({
  displayName: name, bio: '', skills: [], location: '', country: 'NG', providerType: 'individual', policyAcceptedAt: T, createdAt: T, updatedAt: T, ...over
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore();
    // Alice and Dave finished provider onboarding; Bob/Carol/Admin are plain members.
    for (const [uid, name] of [[ALICE, 'Alice'], [DAVE, 'Dave']]) await setDoc(doc(d, 'public_profiles', uid), provider(name));
    for (const [uid, name] of [[BOB, 'Bob'], [CAROL, 'Carol'], [ADMIN, 'Admin']]) {
      await setDoc(doc(d, 'public_profiles', uid), { displayName: name, bio: '', skills: [], location: '', createdAt: T, updatedAt: T });
    }
    await setDoc(doc(d, 'services', 'svc1'), service());
    await setDoc(doc(d, 'services', 'svc2'), service({ status: 'paused', title: 'Paused listing title' }));
    await setDoc(doc(d, 'services', 'svc3'), service({ status: 'removed', title: 'Removed listing title' }));
    for (const status of ['requested', 'accepted', 'in_progress', 'delivered', 'completed', 'cancelled']) {
      await setDoc(doc(d, 'orders', `o_${status}`), order(status));
    }
    await setDoc(doc(d, 'conversations', 'alice_bob_svc1'), {
      participantIds: [ALICE, BOB], participantNames: { alice: 'Alice', bob: 'Bob' }, contextServiceId: 'svc1',
      lastMessage: '', lastSenderId: '', readAt: {}, createdAt: T, updatedAt: T
    });
    await setDoc(doc(d, 'conversations', 'alice_bob_svc1', 'messages', 'm1'), { senderId: BOB, text: 'Hi', createdAt: T });
    await setDoc(doc(d, 'restrictions', DAVE), { reason: 'Repeated scams', restrictedBy: ADMIN, createdAt: T });
    await setDoc(doc(d, 'restriction_statuses', DAVE), { restricted: true, updatedAt: T });
  });
});

/* ------------------------------------------------------------------ */
describe('public profiles', () => {
  const profile = (over: Record<string, unknown> = {}) => ({
    displayName: 'Erin', bio: 'Coach', skills: ['aim'], location: 'Lagos', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
  });
  it('are publicly readable one by one, but cannot be scanned as a collection', async () => {
    await assertSucceeds(getDoc(doc(db(), 'public_profiles', ALICE)));
    await assertFails(getDocs(query(collection(db(), 'public_profiles'), limit(10))));
  });
  it('can be created by their owner only', async () => {
    await assertSucceeds(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile()));
    await assertFails(setDoc(doc(db('mallory'), 'public_profiles', 'erin'), profile()));
    await assertFails(setDoc(doc(db(), 'public_profiles', 'erin'), profile()));
  });
  it('reject private or privileged fields (email, role, admin)', async () => {
    for (const extra of [{ email: 'a@b.c' }, { role: 'admin' }, { admin: true }]) {
      await assertFails(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile(extra)));
    }
  });
  it('can be edited by the owner but not by others, and createdAt is immutable', async () => {
    await assertSucceeds(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { bio: 'New bio', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(BOB), 'public_profiles', ALICE), { bio: 'Hacked', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { role: 'admin', updatedAt: serverTimestamp() }));
  });
  it('cannot be deleted', async () => { await assertFails(deleteDoc(doc(db(ALICE), 'public_profiles', ALICE))); });
  it('accept a country, provider type and business name', async () => {
    await assertSucceeds(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({ country: 'KE', providerType: 'business', businessName: 'Erin Studio' })));
    await assertSucceeds(setDoc(doc(db('fay'), 'public_profiles', 'fay'), profile({ country: 'US', providerType: 'individual' })));
  });
  it('reject a bad country, bad provider type, or a business without a name', async () => {
    await assertFails(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({ country: 'Nigeria' })));
    await assertFails(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({ country: 'ng' })));
    await assertFails(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({ providerType: 'agency' })));
    await assertFails(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({ providerType: 'business' })));
  });
  it('policy acceptance must be server time, can be set once, and cannot be rewritten', async () => {
    await assertFails(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({ policyAcceptedAt: T })));
    await assertSucceeds(updateDoc(doc(db(BOB), 'public_profiles', BOB), { policyAcceptedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { policyAcceptedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
  it('accepts allowlisted HTTPS portfolio links and rejects unsafe URLs or oversized lists', async () => {
    await assertSucceeds(setDoc(doc(db('erin'), 'public_profiles', 'erin'), profile({
      portfolioLinks: ['https://www.youtube.com/@erin', 'https://behance.net/erin_art']
    })));
    await assertSucceeds(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), {
      portfolioLinks: ['https://github.com/alice', 'https://artstation.com/alice'], updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), {
      portfolioLinks: ['http://youtube.com/@alice'], updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), {
      portfolioLinks: ['https://evil.example.com/alice'], updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), {
      portfolioLinks: ['https://youtube.com@evil.example/alice'], updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), {
      portfolioLinks: [
        'https://github.com/a', 'https://youtube.com/@b', 'https://behance.net/c', 'https://dribbble.com/d', 'https://figma.com/@e'
      ],
      updatedAt: serverTimestamp()
    }));
  });
  it('prevents clearing required country or providerType once onboarded while allowing valid updates', async () => {
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { country: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { providerType: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), { providerType: 'business', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(ALICE), 'public_profiles', ALICE), {
      country: 'KE', providerType: 'business', businessName: 'Alice Esports Lab', updatedAt: serverTimestamp()
    }));
  });
});

/* ------------------------------------------------------------------ */
describe('services', () => {
  const create = (over: Record<string, unknown> = {}) => ({
    ...service({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), ...over
  });
  it('active and paused listings are readable by id; removed ones only by owner/admin', async () => {
    await assertSucceeds(getDoc(doc(db(), 'services', 'svc1')));
    await assertFails(getDoc(doc(db(), 'services', 'svc3')));
    await assertFails(getDoc(doc(db(BOB), 'services', 'svc3')));
    await assertSucceeds(getDoc(doc(adminDb(), 'services', 'svc3')));
  });
  it('queries must be constrained so they cannot leak non-active listings', async () => {
    await assertSucceeds(getDocs(query(collection(db(), 'services'), where('status', '==', 'active'), limit(12))));
    await assertFails(getDocs(query(collection(db(), 'services'), where('status', '==', 'active'))));   // no limit
    await assertFails(getDocs(query(collection(db(), 'services'), where('status', '==', 'active'), limit(500))));
    await assertFails(getDocs(query(collection(db(), 'services'), limit(12))));                         // unconstrained
    await assertSucceeds(getDocs(query(collection(db(ALICE), 'services'), where('sellerId', '==', ALICE), limit(50))));
    await assertFails(getDocs(query(collection(db(BOB), 'services'), where('sellerId', '==', ALICE), limit(50))));
    await assertSucceeds(getDocs(query(collection(adminDb(), 'services'), limit(20))));
  });
  it('can be created by a member who has finished provider onboarding', async () => {
    await assertSucceeds(addDoc(collection(db(ALICE), 'services'), create()));
    await assertSucceeds(addDoc(collection(db(ALICE), 'services'), create({ pricingType: 'fixed', priceAmount: 25.5, currency: 'USD' })));
    for (const currency of ['XCG', 'DZD', 'JMD']) {
      await assertSucceeds(addDoc(collection(db(ALICE), 'services'), create({ pricingType: 'fixed', priceAmount: 100, currency })));
    }
  });
  it('cannot be created before onboarding (no provider type, country or policy acceptance)', async () => {
    await assertFails(addDoc(collection(db(BOB), 'services'), create({ sellerId: BOB, sellerName: 'Bob' })));
    await env.withSecurityRulesDisabled(async ctx => {
      const { policyAcceptedAt: _omit, ...noPolicy } = provider('Carol');
      await setDoc(doc(ctx.firestore(), 'public_profiles', CAROL), noPolicy);
    });
    await assertFails(addDoc(collection(db(CAROL), 'services'), create({ sellerId: CAROL, sellerName: 'Carol' })));
  });
  it('rejects bad prices, currencies and a spoofed country', async () => {
    const col = collection(db(ALICE), 'services');
    await assertFails(addDoc(col, create({ priceAmount: 0 })));
    await assertFails(addDoc(col, create({ priceAmount: -5 })));
    await assertFails(addDoc(col, create({ priceAmount: '5000' })));
    await assertFails(addDoc(col, create({ currency: 'BTC' })));
    await assertFails(addDoc(col, create({ currency: 'ngn' })));
    await assertFails(addDoc(col, create({ pricingType: 'hourly' })));
    await assertFails(addDoc(col, create({ priceLabel: 'From ₦5,000' })));      // legacy free-text price is gone
    await assertFails(addDoc(col, create({ sellerCountry: 'US' })));            // must equal the profile country
  });
  it('cannot start with invented ratings', async () => {
    const col = collection(db(ALICE), 'services');
    await assertFails(addDoc(col, create({ ratingCount: 10, ratingSum: 50, ratingAvg: 5 })));
    await assertFails(addDoc(col, create({ ratingAvg: 5 })));
  });
  it('creation rejects spoofed owner/name, bad category, wrong status, extra fields and signed-out users', async () => {
    const col = (uid?: string) => collection(db(uid), 'services');
    await assertFails(addDoc(col(BOB), create()));                                   // sellerId != auth uid
    await assertFails(addDoc(col(ALICE), create({ sellerName: 'Someone Else' })));    // name != profile
    await assertFails(addDoc(col(ALICE), create({ category: 'accounts' })));
    await assertFails(addDoc(col(ALICE), create({ status: 'paused' })));
    await assertFails(addDoc(col(ALICE), create({ isFeatured: true })));
    await assertFails(addDoc(col(ALICE), create({ deliveryDays: 0 })));
    await assertFails(addDoc(col(ALICE), create({ title: 'short' })));
    await assertFails(addDoc(col(ALICE), create({ createdAt: T })));                  // must be server time
    await assertFails(addDoc(col(ALICE), create({ highlights: ['a', 'b', 'c', 'd', 'e', 'f'] })));
    await assertFails(addDoc(col(), create()));
  });
  it('can be edited, paused and reactivated by the owner only', async () => {
    await assertSucceeds(updateDoc(doc(db(ALICE), 'services', 'svc1'), { title: 'Updated listing title', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(ALICE), 'services', 'svc2'), { priceAmount: 20, currency: 'USD', pricingType: 'fixed', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(ALICE), 'services', 'svc1'), { status: 'paused', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(ALICE), 'services', 'svc2'), { status: 'active', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(BOB), 'services', 'svc1'), { title: 'Hijacked title!', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(), 'services', 'svc1'), { title: 'Hijacked title!', updatedAt: serverTimestamp() }));
  });
  it('owner cannot change identity fields, remove their own listing, or edit a removed one', async () => {
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { sellerId: BOB, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { sellerName: 'Fake', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { sellerCountry: 'US', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { ratingAvg: 5, ratingCount: 1, ratingSum: 5, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { lastReviewId: 'o_completed', ratingCount: 1, ratingSum: 5, ratingAvg: 5 }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { status: 'removed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), { moderationNote: 'x', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc3'), { status: 'active', updatedAt: serverTimestamp() }));
  });
  it('listings cannot be deleted', async () => { await assertFails(deleteDoc(doc(db(ALICE), 'services', 'svc1'))); });
  it('administrators may remove or restore (as paused) but not edit content', async () => {
    await assertSucceeds(updateDoc(doc(adminDb(), 'services', 'svc1'), { status: 'removed', moderationNote: 'Violates policy', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(adminDb(), 'services', 'svc3'), { status: 'paused', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adminDb(), 'services', 'svc1'), { status: 'active', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adminDb(), 'services', 'svc1'), { title: 'Admin edited title', updatedAt: serverTimestamp() }));
  });
  it('a user cannot remove a listing by claiming to be admin in the profile or with admin:false', async () => {
    await assertFails(updateDoc(doc(db(BOB, { admin: false }), 'services', 'svc1'), { status: 'removed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(BOB, { role: 'admin' }), 'services', 'svc1'), { status: 'removed', updatedAt: serverTimestamp() }));
  });
});

/* ------------------------------------------------------------------ */
describe('orders', () => {
  const create = (over: Record<string, unknown> = {}) => ({
    ...order('requested', { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }), ...over
  });
  const orders = (uid?: string) => collection(db(uid), 'orders');

  it('a buyer can request an active listing', async () => { await assertSucceeds(addDoc(orders(BOB), create())); });
  it('rejects spoofed buyer, ordering own listing, paused/removed listings and signed-out users', async () => {
    await assertFails(addDoc(orders(CAROL), create()));                       // buyerId != auth
    await assertFails(addDoc(orders(ALICE), create({ buyerId: ALICE, buyerName: 'Alice' }))); // own service
    await assertFails(addDoc(orders(BOB), create({ serviceId: 'svc2' })));    // paused
    await assertFails(addDoc(orders(BOB), create({ serviceId: 'svc3' })));    // removed
    await assertFails(addDoc(orders(), create()));
  });
  it('rejects manipulated seller, price, title, buyer name, status and extra fields', async () => {
    await assertFails(addDoc(orders(BOB), create({ sellerId: CAROL })));
    await assertFails(addDoc(orders(BOB), create({ sellerName: 'Fake' })));
    await assertFails(addDoc(orders(BOB), create({ priceAmount: 1 })));
    await assertFails(addDoc(orders(BOB), create({ currency: 'USD' })));       // currency must match the listing
    await assertFails(addDoc(orders(BOB), create({ pricingType: 'fixed' })));
    await assertFails(addDoc(orders(BOB), create({ deliveryDays: 1 })));
    await assertFails(addDoc(orders(BOB), create({ priceLabel: '₦1' })));
    await assertFails(addDoc(orders(BOB), create({ serviceTitle: 'Other' })));
    await assertFails(addDoc(orders(BOB), create({ buyerName: 'Not Bob' })));
    await assertFails(addDoc(orders(BOB), create({ status: 'accepted' })));
    await assertFails(addDoc(orders(BOB), create({ paid: true })));
    await assertFails(addDoc(orders(BOB), create({ brief: 'too short' })));
    await assertFails(addDoc(orders(BOB), create({ serviceId: 'svc1/messages/x' })));
  });
  it('listings of a restricted provider cannot receive new orders', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'restrictions', ALICE), { reason: 'Policy breach', restrictedBy: ADMIN, createdAt: T });
    });
    await assertFails(addDoc(orders(BOB), create()));
  });
  it('only the two parties can read an order', async () => {
    await assertSucceeds(getDoc(doc(db(BOB), 'orders', 'o_requested')));
    await assertSucceeds(getDoc(doc(db(ALICE), 'orders', 'o_requested')));
    await assertFails(getDoc(doc(db(CAROL), 'orders', 'o_requested')));
    await assertFails(getDoc(doc(db(), 'orders', 'o_requested')));
    await assertSucceeds(getDocs(query(collection(db(BOB), 'orders'), where('buyerId', '==', BOB))));
    await assertFails(getDocs(collection(db(CAROL), 'orders')));
    await assertFails(getDocs(query(collection(db(CAROL), 'orders'), where('sellerId', '==', ALICE))));
  });
  const patch = (uid: string, id: string, data: Record<string, unknown>) =>
    updateDoc(doc(db(uid), 'orders', id), { updatedAt: serverTimestamp(), ...data });

  const inDays = (n: number) => Timestamp.fromMillis(Date.now() + n * 86_400_000);
  const providerCases: [string, Record<string, unknown>][] = [
    ['o_requested', { status: 'accepted', acceptedAt: serverTimestamp(), dueAt: inDays(5) }],
    ['o_requested', { status: 'declined', declinedAt: serverTimestamp() }],
    ['o_requested', { status: 'cancelled', cancelledAt: serverTimestamp() }],
    ['o_accepted', { status: 'in_progress', startedAt: serverTimestamp() }],
    ['o_accepted', { status: 'cancelled', cancelledAt: serverTimestamp() }],
    ['o_in_progress', { status: 'delivered', deliveredAt: serverTimestamp(), deliveryNote: 'Files: https://example.com/x' }],
    ['o_in_progress', { status: 'cancelled', cancelledAt: serverTimestamp() }]
  ];
  for (const [id, data] of providerCases) {
    // each case runs against freshly seeded data (beforeEach), so transitions are independent
    it(`provider may move ${id} to ${data.status}`, async () => { await assertSucceeds(patch(ALICE, id, data)); });
  }
  it('delivery requires a valid note', async () => {
    const d = { status: 'delivered', deliveredAt: serverTimestamp() };
    await assertFails(patch(ALICE, 'o_in_progress', d));
    await assertFails(patch(ALICE, 'o_in_progress', { ...d, deliveryNote: '' }));
    await assertFails(patch(ALICE, 'o_in_progress', { ...d, deliveryNote: 'x'.repeat(1001) }));
  });
  it('accepting requires a future deadline at most 90 days away, and a server acceptedAt', async () => {
    const ok = { status: 'accepted', acceptedAt: serverTimestamp() };
    await assertFails(patch(ALICE, 'o_requested', ok));                                              // no dueAt
    await assertFails(patch(ALICE, 'o_requested', { ...ok, dueAt: inDays(-1) }));                    // in the past
    await assertFails(patch(ALICE, 'o_requested', { ...ok, dueAt: inDays(91) }));                    // too far
    await assertFails(patch(ALICE, 'o_requested', { ...ok, dueAt: 'tomorrow' }));                    // not a timestamp
    await assertFails(patch(ALICE, 'o_requested', { status: 'accepted', dueAt: inDays(3) }));        // no acceptedAt
    await assertFails(patch(ALICE, 'o_requested', { status: 'accepted', acceptedAt: T, dueAt: inDays(3) })); // client time
    await assertSucceeds(patch(ALICE, 'o_requested', { ...ok, dueAt: inDays(89) }));
  });
  it('a stage timestamp must be present, server-set and match the new status', async () => {
    await assertFails(patch(ALICE, 'o_accepted', { status: 'in_progress' }));                         // missing startedAt
    await assertFails(patch(ALICE, 'o_accepted', { status: 'in_progress', startedAt: T }));
    await assertFails(patch(ALICE, 'o_accepted', { status: 'in_progress', deliveredAt: serverTimestamp() })); // wrong stage key
    await assertFails(patch(BOB, 'o_delivered', { status: 'completed' }));                            // missing completedAt
    await assertSucceeds(patch(BOB, 'o_delivered', { status: 'completed', completedAt: serverTimestamp() }));
  });
  it('buyer can cancel a pending request and confirm delivered work', async () => {
    await assertSucceeds(patch(BOB, 'o_requested', { status: 'cancelled', cancelledAt: serverTimestamp() }));
    await assertSucceeds(patch(BOB, 'o_delivered', { status: 'completed', completedAt: serverTimestamp() }));
  });
  it('buyer cannot perform provider-controlled transitions', async () => {
    await assertFails(patch(BOB, 'o_requested', { status: 'accepted', acceptedAt: serverTimestamp(), dueAt: inDays(3) }));
    await assertFails(patch(BOB, 'o_requested', { status: 'declined', declinedAt: serverTimestamp() }));
    await assertFails(patch(BOB, 'o_accepted', { status: 'in_progress', startedAt: serverTimestamp() }));
    await assertFails(patch(BOB, 'o_in_progress', { status: 'delivered', deliveredAt: serverTimestamp(), deliveryNote: 'self delivered' }));
    await assertFails(patch(BOB, 'o_accepted', { status: 'cancelled', cancelledAt: serverTimestamp() }));
  });
  it('provider cannot complete an order on behalf of the buyer', async () => {
    await assertFails(patch(ALICE, 'o_delivered', { status: 'completed', completedAt: serverTimestamp() }));
    await assertFails(patch(ALICE, 'o_in_progress', { status: 'completed', completedAt: serverTimestamp() }));
  });
  it('invalid, skipped and repeated transitions are rejected', async () => {
    await assertFails(patch(ALICE, 'o_requested', { status: 'in_progress', startedAt: serverTimestamp() }));
    await assertFails(patch(ALICE, 'o_requested', { status: 'delivered', deliveredAt: serverTimestamp(), deliveryNote: 'note' }));
    await assertFails(patch(ALICE, 'o_accepted', { status: 'delivered', deliveredAt: serverTimestamp(), deliveryNote: 'note' }));
    await assertFails(patch(BOB, 'o_in_progress', { status: 'completed', completedAt: serverTimestamp() }));
    await assertFails(patch(ALICE, 'o_accepted', { status: 'accepted', acceptedAt: serverTimestamp(), dueAt: inDays(3) })); // duplicate
    for (const id of ['o_completed', 'o_cancelled']) {                              // terminal states
      await assertFails(patch(ALICE, id, { status: 'cancelled', cancelledAt: serverTimestamp() }));
      await assertFails(patch(BOB, id, { status: 'requested' }));
    }
  });
  it('identity, price, brief and listing reference are immutable', async () => {
    for (const data of [{ sellerId: CAROL }, { buyerId: CAROL }, { priceAmount: 1 }, { currency: 'USD' }, { brief: 'Changed brief text for this order' },
      { serviceId: 'svc2' }, { buyerName: 'X' }, { paid: true }]) {
      await assertFails(patch(ALICE, 'o_requested', { status: 'accepted', acceptedAt: serverTimestamp(), dueAt: inDays(3), ...data }));
      await assertFails(patch(BOB, 'o_requested', { status: 'cancelled', cancelledAt: serverTimestamp(), ...data }));
    }
  });
  it('unrelated users and signed-out users cannot change or delete orders', async () => {
    await assertFails(patch(CAROL, 'o_requested', { status: 'cancelled', cancelledAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(), 'orders', 'o_requested'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db(ALICE), 'orders', 'o_requested')));
    await assertFails(deleteDoc(doc(db(BOB), 'orders', 'o_requested')));
  });
  it('updatedAt must be the server time', async () => {
    await assertFails(updateDoc(doc(db(ALICE), 'orders', 'o_requested'), { status: 'accepted', acceptedAt: serverTimestamp(), dueAt: inDays(3), updatedAt: T }));
  });
  it('restricted providers cannot mutate existing orders, while buyers and admins have safe resolution paths', async () => {
    await assertFails(patch(BOB, 'o_in_progress', { status: 'cancelled', cancelledAt: serverTimestamp() }));
    await assertFails(patch(BOB, 'o_delivered', { status: 'cancelled', cancelledAt: serverTimestamp() }));

    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'restrictions', ALICE), { reason: 'Fraud investigation', restrictedBy: ADMIN, createdAt: T });
    });

    // Restricted provider cannot bypass restriction on any existing order
    await assertFails(patch(ALICE, 'o_requested', { status: 'accepted', acceptedAt: serverTimestamp(), dueAt: inDays(3) }));
    await assertFails(patch(ALICE, 'o_accepted', { status: 'in_progress', startedAt: serverTimestamp() }));
    await assertFails(patch(ALICE, 'o_in_progress', { status: 'delivered', deliveredAt: serverTimestamp(), deliveryNote: 'Done' }));
    await assertFails(patch(ALICE, 'o_accepted', { status: 'cancelled', cancelledAt: serverTimestamp() }));
    await assertFails(patch(ALICE, 'o_accepted', { status: 'cancelled', cancelledAt: serverTimestamp(), resolvedBy: ALICE, resolutionNote: 'Fake admin' }));

    // Buyer is not stranded: can still confirm delivered work or cancel open/accepted/in_progress/delivered orders while provider is restricted
    await assertSucceeds(patch(BOB, 'o_delivered', { status: 'completed', completedAt: serverTimestamp() }));
    await assertSucceeds(patch(BOB, 'o_accepted', { status: 'cancelled', cancelledAt: serverTimestamp() }));
    await assertSucceeds(patch(BOB, 'o_in_progress', { status: 'cancelled', cancelledAt: serverTimestamp() }));
  });
  it('administrators can read bounded order lists and resolve open orders with an audit note', async () => {
    await assertSucceeds(getDoc(doc(adminDb(), 'orders', 'o_requested')));
    await assertSucceeds(getDocs(query(collection(adminDb(), 'orders'), where('sellerId', '==', ALICE), limit(50))));
    await assertFails(getDocs(collection(adminDb(), 'orders'))); // unbounded admin scan blocked

    const resolvePatch = {
      status: 'cancelled', cancelledAt: serverTimestamp(), resolvedBy: ADMIN,
      resolutionNote: 'Provider suspended before completion; order closed by moderation.', updatedAt: serverTimestamp()
    };
    const d = adminDb();
    const batch = writeBatch(d);
    batch.update(doc(d, 'orders', 'o_in_progress'), resolvePatch);
    batch.set(doc(collection(d, 'moderation_log')), {
      action: 'order_admin_cancelled', targetType: 'order', targetId: 'o_in_progress',
      adminId: ADMIN, note: resolvePatch.resolutionNote, createdAt: serverTimestamp()
    });
    await assertSucceeds(batch.commit());

    await assertFails(updateDoc(doc(adminDb(), 'orders', 'o_completed'), resolvePatch)); // terminal order rejected
    await assertFails(updateDoc(doc(adminDb(), 'orders', 'o_accepted'), { ...resolvePatch, priceAmount: 1 }));
    await assertFails(updateDoc(doc(adminDb(), 'orders', 'o_accepted'), { ...resolvePatch, resolvedBy: BOB }));
    await assertFails(updateDoc(doc(db(BOB), 'orders', 'o_accepted'), resolvePatch)); // non-admin rejected
  });
});

/* ------------------------------------------------------------------ */
describe('conversations and messages', () => {
  const convo = (over: Record<string, unknown> = {}) => ({
    participantIds: [ALICE, CAROL], participantNames: { alice: 'Alice', carol: 'Carol' }, contextServiceId: 'svc1',
    lastMessage: '', lastSenderId: '', readAt: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
  });
  const ref = (uid: string, id: string) => doc(db(uid), 'conversations', id);

  it('a participant can create the conversation using the deterministic ID', async () => {
    await assertSucceeds(setDoc(ref(CAROL, 'alice_carol_svc1'), convo()));
  });
  it('rejects wrong IDs, unsorted participants, fake/removed context, wrong names and outsiders', async () => {
    await assertFails(setDoc(ref(CAROL, 'anything'), convo()));
    await assertFails(setDoc(ref(CAROL, 'carol_alice_svc1'), convo({ participantIds: [CAROL, ALICE], participantNames: { carol: 'Carol', alice: 'Alice' } })));
    await assertFails(setDoc(ref(CAROL, 'carol_carol_svc1'), convo({ participantIds: [CAROL, CAROL], participantNames: { carol: 'Carol' } })));
    await assertFails(setDoc(ref(CAROL, 'alice_carol_missing'), convo({ contextServiceId: 'missing' })));
    await assertFails(setDoc(ref(CAROL, 'alice_carol_svc3'), convo({ contextServiceId: 'svc3' }))); // moderation-removed listing
    await assertFails(setDoc(ref(CAROL, 'alice_carol_svc1'), convo({ participantNames: { alice: 'Alice', carol: 'Fake' } })));
    await assertFails(setDoc(ref(CAROL, 'alice_carol_svc1'), convo({ lastMessage: 'pre-filled' })));
    await assertFails(setDoc(ref(BOB, 'alice_carol_svc1'), convo()));              // bob is not a participant
    await assertFails(setDoc(ref(CAROL, 'bob_carol_svc1'), convo({ participantIds: [BOB, CAROL], participantNames: { bob: 'Bob', carol: 'Carol' } }))); // service seller is neither
  });
  it('deduplicates repeated or concurrent conversation creation to the canonical document', async () => {
    const carolDb = db(CAROL);
    const cRef = doc(carolDb, 'conversations', 'alice_carol_svc1');
    await assertSucceeds(Promise.all([0, 1].map(() => runTransaction(carolDb, async tx => {
      const existing = await tx.get(cRef);
      if (!existing.exists()) tx.set(cRef, convo());
    }))));
    // A second raw create attempt cannot overwrite or duplicate an existing thread
    await assertFails(setDoc(cRef, convo()));
  });
  it('a provider cannot start a conversation with a member (buyers initiate; providers reply)', async () => {
    await assertFails(setDoc(ref(ALICE, 'alice_carol_svc1'), convo()));
    // ...but a provider can still reply inside an existing thread
    await assertSucceeds(setDoc(doc(db(ALICE), 'conversations', 'alice_bob_svc1', 'messages', 'reply1'), { senderId: ALICE, text: 'On it', createdAt: serverTimestamp() }));
  });
  it('only participants can read a conversation', async () => {
    await assertSucceeds(getDoc(ref(ALICE, 'alice_bob_svc1')));
    await assertSucceeds(getDoc(ref(BOB, 'alice_bob_svc1')));
    await assertFails(getDoc(ref(CAROL, 'alice_bob_svc1')));
    await assertFails(getDoc(doc(db(), 'conversations', 'alice_bob_svc1')));
    await assertSucceeds(getDocs(query(collection(db(BOB), 'conversations'), where('participantIds', 'array-contains', BOB))));
    await assertFails(getDocs(query(collection(db(CAROL), 'conversations'), where('participantIds', 'array-contains', BOB))));
  });
  it('only participants can update lastMessage; nothing else may change', async () => {
    await assertSucceeds(updateDoc(ref(BOB, 'alice_bob_svc1'), { lastMessage: 'hello', lastSenderId: BOB, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(BOB, 'alice_bob_svc1'), { lastMessage: 'hello', lastSenderId: ALICE, updatedAt: serverTimestamp() })); // spoofed sender
    await assertFails(updateDoc(ref(CAROL, 'alice_bob_svc1'), { lastMessage: 'hello', lastSenderId: CAROL, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(BOB, 'alice_bob_svc1'), { participantIds: [BOB, CAROL], updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(ref(BOB, 'alice_bob_svc1')));
  });
  it('a participant can mark a conversation read, but only their own marker', async () => {
    await assertSucceeds(updateDoc(ref(BOB, 'alice_bob_svc1'), { [`readAt.${BOB}`]: serverTimestamp() }));
    await assertFails(updateDoc(ref(BOB, 'alice_bob_svc1'), { [`readAt.${ALICE}`]: serverTimestamp() }));  // someone else's marker
    await assertFails(updateDoc(ref(BOB, 'alice_bob_svc1'), { [`readAt.${BOB}`]: T }));                    // client time
    await assertFails(updateDoc(ref(CAROL, 'alice_bob_svc1'), { [`readAt.${CAROL}`]: serverTimestamp() })); // outsider
  });
  const msg = (uid: string, id: string) => doc(db(uid), 'conversations', 'alice_bob_svc1', 'messages', id);
  it('participants can send messages as themselves', async () => {
    await assertSucceeds(setDoc(msg(ALICE, 'm2'), { senderId: ALICE, text: 'Hello', createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(msg(BOB, 'm3'), { senderId: BOB, text: 'Hi back', createdAt: serverTimestamp() }));
  });
  it('rejects non-participants, spoofed senders, extra fields, empty/oversized text and wrong timestamps', async () => {
    await assertFails(setDoc(msg(CAROL, 'm4'), { senderId: CAROL, text: 'Hi', createdAt: serverTimestamp() }));
    await assertFails(setDoc(msg(BOB, 'm4'), { senderId: ALICE, text: 'Spoof', createdAt: serverTimestamp() }));
    await assertFails(setDoc(msg(BOB, 'm4'), { senderId: BOB, text: 'Hi', createdAt: serverTimestamp(), extra: 1 }));
    await assertFails(setDoc(msg(BOB, 'm4'), { senderId: BOB, text: '', createdAt: serverTimestamp() }));
    await assertFails(setDoc(msg(BOB, 'm4'), { senderId: BOB, text: 'x'.repeat(2001), createdAt: serverTimestamp() }));
    await assertFails(setDoc(msg(BOB, 'm4'), { senderId: BOB, text: 'Hi', createdAt: T }));
    await assertFails(setDoc(doc(db(), 'conversations', 'alice_bob_svc1', 'messages', 'm4'), { senderId: BOB, text: 'Hi', createdAt: serverTimestamp() }));
  });
  it('only participants can read messages; messages are immutable', async () => {
    await assertSucceeds(getDoc(msg(ALICE, 'm1')));
    await assertFails(getDoc(msg(CAROL, 'm1')));
    await assertSucceeds(getDocs(collection(db(BOB), 'conversations', 'alice_bob_svc1', 'messages')));
    await assertFails(getDocs(collection(db(CAROL), 'conversations', 'alice_bob_svc1', 'messages')));
    await assertFails(updateDoc(msg(BOB, 'm1'), { text: 'edited' }));
    await assertFails(deleteDoc(msg(BOB, 'm1')));
  });
});

/* ------------------------------------------------------------------ */
describe('reviews and rating aggregates', () => {
  const review = (over: Record<string, unknown> = {}) => ({
    orderId: 'o_completed', serviceId: 'svc1', sellerId: ALICE, buyerId: BOB, buyerName: 'Bob', rating: 5,
    comment: 'Excellent work and quick delivery.', createdAt: serverTimestamp(), ...over
  });
  const bump = (over: Record<string, unknown> = {}) => ({
    ratingCount: 1, ratingSum: 5, ratingAvg: 5, lastReviewId: 'o_completed', ...over
  });
  /** Writes review + listing aggregate atomically, the only combination the rules accept. */
  const submit = (uid: string | undefined, r: Record<string, unknown> = {}, b: Record<string, unknown> = {}, id = 'o_completed', serviceId = 'svc1') => {
    const d = db(uid);
    const batch = writeBatch(d);
    batch.set(doc(d, 'reviews', id), review(r));
    batch.update(doc(d, 'services', serviceId), bump({ lastReviewId: id, ...b }));
    return batch.commit();
  };

  it('the buyer of a completed order can review it once; the listing aggregate moves with it', async () => {
    await assertSucceeds(submit(BOB));
    await assertSucceeds(getDoc(doc(db(), 'reviews', 'o_completed')));
    await assertSucceeds(getDocs(query(collection(db(), 'reviews'), where('sellerId', '==', ALICE), limit(20))));
    await assertFails(getDocs(query(collection(db(), 'reviews'), where('sellerId', '==', ALICE))));
  });
  it('a review without the matching aggregate update is rejected', async () => {
    await assertFails(setDoc(doc(db(BOB), 'reviews', 'o_completed'), review()));
  });
  it('an aggregate update without a genuine review is rejected (no invented ratings)', async () => {
    await assertFails(updateDoc(doc(db(BOB), 'services', 'svc1'), bump()));
    await assertFails(updateDoc(doc(db(CAROL), 'services', 'svc1'), bump({ lastReviewId: 'ghost' })));
    await assertFails(updateDoc(doc(db(ALICE), 'services', 'svc1'), bump()));                       // owner cannot self-rate
    await assertFails(updateDoc(doc(db(), 'services', 'svc1'), bump()));
  });
  it('the aggregate must be exactly count+1, sum+rating, and a consistent average', async () => {
    await assertFails(submit(BOB, {}, { ratingCount: 5 }));
    await assertFails(submit(BOB, {}, { ratingSum: 50 }));
    await assertFails(submit(BOB, {}, { ratingAvg: 4 }));
    await assertFails(submit(BOB, { rating: 1 }, { ratingSum: 5, ratingAvg: 5 }));
    await assertFails(submit(BOB, {}, { ratingCount: 2, ratingSum: 5, ratingAvg: 2.5 }));
    await assertSucceeds(submit(BOB, { rating: 4 }, { ratingSum: 4, ratingAvg: 4 }));
  });
  it('a second review for the same order is rejected (duplicate prevention)', async () => {
    await assertSucceeds(submit(BOB));
    await assertFails(submit(BOB, { rating: 1 }, { ratingCount: 2, ratingSum: 6, ratingAvg: 3 }));
  });
  it('keeps a running average across different buyers and orders', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'services', 'svc1'), service({ ratingCount: 1, ratingSum: 3, ratingAvg: 3 }));
      await setDoc(doc(d, 'orders', 'o_two'), order('completed', { buyerId: CAROL, buyerName: 'Carol' }));
    });
    await assertSucceeds(submit(CAROL, { orderId: 'o_two', buyerId: CAROL, buyerName: 'Carol', rating: 4 },
      { ratingCount: 2, ratingSum: 7, ratingAvg: 3.5 }, 'o_two'));
  });
  it('rejects self-reviews, non-buyers and signed-out users', async () => {
    await assertFails(submit(ALICE, { buyerId: ALICE, buyerName: 'Alice' }));
    await assertFails(submit(CAROL, { buyerId: CAROL, buyerName: 'Carol' }));
    await assertFails(submit(CAROL));                                                   // spoofed buyerId
    await assertFails(submit(undefined));
  });
  it('rejects reviews of orders that are not completed or do not exist', async () => {
    for (const status of ['requested', 'accepted', 'in_progress', 'delivered', 'cancelled']) {
      await assertFails(submit(BOB, { orderId: `o_${status}` }, {}, `o_${status}`));
    }
    await assertFails(submit(BOB, { orderId: 'ghost' }, {}, 'ghost'));
  });
  it('rejects mismatched IDs, seller, service and buyer name', async () => {
    await assertFails(submit(BOB, {}, {}, 'random-id'));
    await assertFails(submit(BOB, { sellerId: CAROL }));
    await assertFails(submit(BOB, { serviceId: 'svc2' }));
    await assertFails(submit(BOB, { buyerName: 'Totally Someone Else' }));
  });
  it('rejects invalid ratings, comments, extra fields and client timestamps', async () => {
    for (const rating of [0, 6, 3.5, '5']) await assertFails(submit(BOB, { rating }));
    await assertFails(submit(BOB, { comment: 'ok' }));
    await assertFails(submit(BOB, { comment: 'x'.repeat(601) }));
    await assertFails(submit(BOB, { verified: true }));
    await assertFails(submit(BOB, { createdAt: T }));
  });
  it('reviews are immutable', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'reviews', 'o_completed'), review({ createdAt: T })); });
    await assertFails(updateDoc(doc(db(BOB), 'reviews', 'o_completed'), { rating: 1 }));
    await assertFails(deleteDoc(doc(db(BOB), 'reviews', 'o_completed')));
  });
});

/* ------------------------------------------------------------------ */
describe('provider verification', () => {
  const requestDoc = (over: Record<string, unknown> = {}) => ({
    displayName: 'Alice', providerType: 'individual', country: 'NG', note: 'Portfolio: https://example.com/alice',
    status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
  });
  const verified = (over: Record<string, unknown> = {}) => ({ status: 'verified', verifiedBy: ADMIN, verifiedAt: serverTimestamp(), ...over });

  it('a verified badge exists only as an administrator-written record', async () => {
    await assertSucceeds(setDoc(doc(adminDb(), 'provider_verifications', ALICE), verified()));
    await assertFails(setDoc(doc(db(ALICE), 'provider_verifications', ALICE), verified({ verifiedBy: ALICE })));
    await assertFails(setDoc(doc(db(ALICE, { admin: false }), 'provider_verifications', ALICE), verified()));
    await assertFails(setDoc(doc(db(), 'provider_verifications', ALICE), verified()));
    await assertFails(setDoc(doc(adminDb(), 'provider_verifications', ALICE), verified({ status: 'pending' })));
    await assertFails(setDoc(doc(adminDb(), 'provider_verifications', ALICE), verified({ verifiedBy: BOB })));
    await assertFails(setDoc(doc(adminDb(), 'provider_verifications', ALICE), verified({ verifiedAt: T })));
  });
  it('anyone can read one status, nobody but admins can list, only admins can revoke', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'provider_verifications', ALICE), verified({ verifiedAt: T })); });
    await assertSucceeds(getDoc(doc(db(), 'provider_verifications', ALICE)));
    await assertSucceeds(getDoc(doc(db(), 'provider_verifications', BOB)));          // absent = not verified
    await assertFails(getDocs(query(collection(db(BOB), 'provider_verifications'), limit(10))));
    await assertSucceeds(getDocs(query(collection(adminDb(), 'provider_verifications'), limit(10))));
    await assertFails(deleteDoc(doc(db(ALICE), 'provider_verifications', ALICE)));
    await assertFails(updateDoc(doc(adminDb(), 'provider_verifications', ALICE), { note: 'x' }));
    await assertSucceeds(deleteDoc(doc(adminDb(), 'provider_verifications', ALICE)));
  });
  it('a provider can request verification only for themselves, with a matching profile', async () => {
    await assertSucceeds(setDoc(doc(db(ALICE), 'verification_requests', ALICE), requestDoc()));
    await assertFails(setDoc(doc(db(BOB), 'verification_requests', ALICE), requestDoc()));                // not the owner
    await assertFails(setDoc(doc(db(ALICE), 'verification_requests', ALICE), requestDoc({ displayName: 'Other' })));
    await assertFails(setDoc(doc(db(ALICE), 'verification_requests', ALICE), requestDoc({ country: 'US' })));
    await assertFails(setDoc(doc(db(ALICE), 'verification_requests', ALICE), requestDoc({ status: 'approved' })));
    await assertFails(setDoc(doc(db(ALICE), 'verification_requests', ALICE), requestDoc({ note: 'short' })));
    await assertFails(setDoc(doc(db(DAVE), 'verification_requests', DAVE), requestDoc({ displayName: 'Dave' }))); // restricted
    await assertFails(setDoc(doc(db(), 'verification_requests', ALICE), requestDoc()));
  });
  it('only the owner and admins can read a request; only admins can decide it', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'verification_requests', ALICE), requestDoc({ createdAt: T, updatedAt: T })); });
    await assertSucceeds(getDoc(doc(db(ALICE), 'verification_requests', ALICE)));
    await assertFails(getDoc(doc(db(BOB), 'verification_requests', ALICE)));
    await assertSucceeds(getDocs(query(collection(adminDb(), 'verification_requests'), where('status', '==', 'pending'), limit(10))));
    await assertFails(getDocs(query(collection(db(ALICE), 'verification_requests'), where('status', '==', 'pending'), limit(10))));
    const decide = (status: string) => ({ status, decisionNote: 'Checked', decidedBy: ADMIN, updatedAt: serverTimestamp() });
    await assertFails(updateDoc(doc(db(ALICE), 'verification_requests', ALICE), decide('approved')));       // cannot self-approve
    await assertFails(updateDoc(doc(adminDb(), 'verification_requests', ALICE), { ...decide('approved'), decidedBy: BOB }));
    await assertFails(updateDoc(doc(adminDb(), 'verification_requests', ALICE), decide('pending')));
    await assertSucceeds(updateDoc(doc(adminDb(), 'verification_requests', ALICE), decide('rejected')));
  });
  it('a rejected request can be resubmitted by its owner; an approved one cannot', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'verification_requests', ALICE), requestDoc({ status: 'rejected', createdAt: T, updatedAt: T }));
      await setDoc(doc(ctx.firestore(), 'verification_requests', DAVE), requestDoc({ displayName: 'Dave', status: 'approved', createdAt: T, updatedAt: T }));
    });
    await assertSucceeds(updateDoc(doc(db(ALICE), 'verification_requests', ALICE), { note: 'More evidence: https://example.com/more', status: 'pending', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(DAVE), 'verification_requests', DAVE), { note: 'Another note for review', status: 'pending', updatedAt: serverTimestamp() }));
  });
  it('approving writes the badge and an audit record in one atomic admin batch', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'verification_requests', ALICE), requestDoc({ createdAt: T, updatedAt: T })); });
    const d = adminDb();
    const batch = writeBatch(d);
    batch.update(doc(d, 'verification_requests', ALICE), { status: 'approved', decisionNote: 'ID checked', decidedBy: ADMIN, updatedAt: serverTimestamp() });
    batch.set(doc(d, 'provider_verifications', ALICE), verified());
    batch.set(doc(collection(d, 'moderation_log')), { action: 'verification_approved', targetType: 'user', targetId: ALICE, adminId: ADMIN, note: 'ID checked', createdAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
});

/* ------------------------------------------------------------------ */
describe('moderation audit log', () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    action: 'report_remove_listing', targetType: 'service', targetId: 'svc1', adminId: ADMIN, note: 'Scam', createdAt: serverTimestamp(), ...over
  });
  it('is append-only and admin-only', async () => {
    await assertSucceeds(addDoc(collection(adminDb(), 'moderation_log'), entry()));
    await assertFails(addDoc(collection(db(BOB), 'moderation_log'), entry({ adminId: BOB })));
    await assertFails(addDoc(collection(adminDb(), 'moderation_log'), entry({ adminId: BOB })));      // must record the real admin
    await assertFails(addDoc(collection(adminDb(), 'moderation_log'), entry({ createdAt: T })));
    await assertFails(addDoc(collection(adminDb(), 'moderation_log'), entry({ extra: 1 })));
    await assertFails(addDoc(collection(db(), 'moderation_log'), entry()));
  });
  it('cannot be edited, deleted or read by non-admins', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'moderation_log', 'l1'), entry({ createdAt: T })); });
    await assertFails(updateDoc(doc(adminDb(), 'moderation_log', 'l1'), { note: 'rewritten' }));
    await assertFails(deleteDoc(doc(adminDb(), 'moderation_log', 'l1')));
    await assertFails(getDoc(doc(db(BOB), 'moderation_log', 'l1')));
    await assertSucceeds(getDoc(doc(adminDb(), 'moderation_log', 'l1')));
  });
});

/* ------------------------------------------------------------------ */
describe('reports and moderation', () => {
  const report = (over: Record<string, unknown> = {}) => ({
    reporterId: BOB, targetType: 'service', targetId: 'svc1', reason: 'Misleading service', details: 'Does not match photos',
    createdAt: serverTimestamp(), status: 'open', ...over
  });
  const rp = (uid: string | undefined, id: string) => doc(uid === ADMIN ? adminDb() : db(uid), 'reports', id);

  it('a member can report a listing or another user once', async () => {
    await assertSucceeds(setDoc(rp(BOB, 'bob_service_svc1'), report()));
    await assertSucceeds(setDoc(rp(BOB, 'bob_user_alice'), report({ targetType: 'user', targetId: ALICE })));
    await assertFails(setDoc(rp(BOB, 'bob_service_svc1'), report({ reason: 'Again' }))); // duplicate = update = denied
  });
  it('rejects spoofed reporter, bad IDs, bad types, self-reports, preset status and signed-out users', async () => {
    await assertFails(setDoc(rp(CAROL, 'bob_service_svc1'), report()));
    await assertFails(setDoc(rp(BOB, 'random'), report()));
    await assertFails(setDoc(rp(BOB, 'bob_message_x'), report({ targetType: 'message', targetId: 'x' })));
    await assertFails(setDoc(rp(BOB, 'bob_user_bob'), report({ targetType: 'user', targetId: BOB })));
    await assertFails(setDoc(rp(BOB, 'bob_service_svc1'), report({ status: 'actioned' })));
    await assertFails(setDoc(rp(BOB, 'bob_service_svc1'), report({ reason: 'x' })));
    await assertFails(setDoc(rp(BOB, 'bob_service_svc1'), report({ targetId: 'a/b' })));
    await assertFails(setDoc(rp(BOB, 'bob_service_ghost'), report({ targetId: 'ghost' })));                     // target must exist
    await assertFails(setDoc(rp(BOB, 'bob_user_ghost'), report({ targetType: 'user', targetId: 'ghost' })));
    await assertFails(setDoc(rp(undefined, 'bob_service_svc1'), report()));
  });
  it('ordinary users (even the reporter) cannot read reports; admins can', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'reports', 'bob_service_svc1'), report({ createdAt: T })); });
    await assertFails(getDoc(rp(BOB, 'bob_service_svc1')));
    await assertFails(getDoc(rp(ALICE, 'bob_service_svc1')));
    await assertFails(getDocs(collection(db(BOB), 'reports')));
    await assertSucceeds(getDoc(rp(ADMIN, 'bob_service_svc1')));
    await assertSucceeds(getDocs(query(collection(adminDb(), 'reports'), where('status', '==', 'open'))));
  });
  it('only admins can record decisions, with the required fields', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'reports', 'r1'), report({ createdAt: T })); });
    const decision = { status: 'dismissed', resolution: 'No violation', reviewedBy: ADMIN, updatedAt: serverTimestamp() };
    await assertFails(updateDoc(doc(db(BOB), 'reports', 'r1'), decision));
    await assertFails(updateDoc(doc(db(BOB, { admin: false }), 'reports', 'r1'), decision));
    await assertFails(updateDoc(doc(adminDb(), 'reports', 'r1'), { ...decision, reviewedBy: CAROL }));
    await assertFails(updateDoc(doc(adminDb(), 'reports', 'r1'), { status: 'dismissed', reviewedBy: ADMIN, updatedAt: serverTimestamp() })); // no resolution
    await assertFails(updateDoc(doc(adminDb(), 'reports', 'r1'), { ...decision, status: 'open' }));
    await assertFails(updateDoc(doc(adminDb(), 'reports', 'r1'), { ...decision, targetId: 'other' }));
    await assertSucceeds(updateDoc(doc(adminDb(), 'reports', 'r1'), decision));
    await assertFails(deleteDoc(doc(adminDb(), 'reports', 'r1')));
  });
  it('an admin can remove a listing and record the decision in one atomic batch', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'reports', 'r2'), report({ createdAt: T })); });
    const d = adminDb();
    const batch = writeBatch(d);
    batch.update(doc(d, 'services', 'svc1'), { status: 'removed', moderationNote: 'Scam', updatedAt: serverTimestamp() });
    batch.update(doc(d, 'reports', 'r2'), { status: 'actioned', resolution: 'Removed listing', reviewedBy: ADMIN, updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
});

/* ------------------------------------------------------------------ */
describe('restrictions and admin privilege', () => {
  const restr = (over: Record<string, unknown> = {}) => ({ reason: 'Repeated scam listings', restrictedBy: ADMIN, createdAt: serverTimestamp(), ...over });

  it('only admins can restrict or lift restrictions, and not themselves', async () => {
    await assertSucceeds(setDoc(doc(adminDb(), 'restrictions', CAROL), restr()));
    await assertFails(setDoc(doc(db(BOB), 'restrictions', CAROL), restr({ restrictedBy: BOB })));
    await assertFails(setDoc(doc(db(CAROL), 'restrictions', CAROL), restr({ restrictedBy: CAROL })));
    await assertFails(setDoc(doc(adminDb(), 'restrictions', ADMIN), restr()));
    await assertFails(setDoc(doc(adminDb(), 'restrictions', CAROL), restr({ restrictedBy: BOB })));
    await assertFails(setDoc(doc(adminDb(), 'restrictions', CAROL), restr({ reason: 'x' })));
    await assertSucceeds(deleteDoc(doc(adminDb(), 'restrictions', DAVE)));
  });
  it('a restricted user cannot lift their own restriction, and can read only their own notice', async () => {
    await assertFails(deleteDoc(doc(db(DAVE), 'restrictions', DAVE)));
    await assertFails(updateDoc(doc(db(DAVE), 'restrictions', DAVE), { reason: 'edited' }));
    await assertSucceeds(getDoc(doc(db(DAVE), 'restrictions', DAVE)));
    await assertFails(getDoc(doc(db(BOB), 'restrictions', DAVE)));
    await assertFails(getDocs(collection(db(BOB), 'restrictions')));
    await assertSucceeds(getDocs(collection(adminDb(), 'restrictions')));
  });
  it('restriction_statuses is auth-only get, list-denied, admin-only, and atomically synced with restrictions', async () => {
    // Unauthenticated reads fail for both existing and absent restriction_statuses docs
    await assertFails(getDoc(doc(db(), 'restriction_statuses', DAVE)));
    await assertFails(getDoc(doc(db(), 'restriction_statuses', ALICE)));

    // Authenticated buyers/members can read individual status without seeing private moderation reason/adminId
    const pubSnap = await assertSucceeds(getDoc(doc(db(BOB), 'restriction_statuses', DAVE)));
    expect(pubSnap.exists()).toBe(true);
    expect(Object.keys(pubSnap.data() ?? {}).sort()).toEqual(['restricted', 'updatedAt']);
    expect(pubSnap.data()?.restricted).toBe(true);
    await assertSucceeds(getDoc(doc(db(CAROL), 'restriction_statuses', DAVE)));
    await assertSucceeds(getDoc(doc(db(BOB), 'restriction_statuses', ALICE))); // absent = unrestricted
    await assertFails(getDoc(doc(db(BOB), 'restrictions', DAVE))); // private moderation record stays denied
    await assertFails(getDocs(collection(db(), 'restriction_statuses')));
    await assertFails(getDocs(collection(db(BOB), 'restriction_statuses')));
    await assertFails(getDocs(collection(adminDb(), 'restriction_statuses')));

    // Ordinary users and fake admin claims cannot create, update, or delete restriction_statuses
    const validStatus = { restricted: true, updatedAt: serverTimestamp() };
    await assertFails(setDoc(doc(db(BOB), 'restriction_statuses', ALICE), validStatus));
    await assertFails(setDoc(doc(db(ALICE), 'restriction_statuses', ALICE), validStatus));
    await assertFails(setDoc(doc(db(DAVE), 'restriction_statuses', DAVE), { restricted: false, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db(DAVE), 'restriction_statuses', DAVE)));
    await assertFails(setDoc(doc(db(BOB, { admin: false }), 'restriction_statuses', CAROL), validStatus));
    await assertFails(setDoc(doc(db(BOB, { role: 'admin' }), 'restriction_statuses', CAROL), validStatus));
    await assertFails(setDoc(doc(db(), 'restriction_statuses', CAROL), validStatus));

    // Trusted admins remain constrained by matching restrictions/{uid} and strict schema
    await assertFails(setDoc(doc(adminDb(), 'restriction_statuses', ALICE), validStatus));
    await assertFails(deleteDoc(doc(adminDb(), 'restriction_statuses', DAVE)));
    await assertFails(setDoc(doc(adminDb(), 'restriction_statuses', DAVE), { restricted: true, reason: 'leak', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(adminDb(), 'restriction_statuses', DAVE), { restricted: false, updatedAt: serverTimestamp() }));

    // Unrestricted seller preserves original rules: buyer cannot cancel accepted/in_progress/delivered
    await assertFails(updateDoc(doc(db(BOB), 'orders', 'o_accepted'), { status: 'cancelled', cancelledAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(BOB), 'orders', 'o_in_progress'), { status: 'cancelled', cancelledAt: serverTimestamp(), updatedAt: serverTimestamp() }));

    // Atomic admin restrict: batch creates restrictions/{ALICE} + restriction_statuses/{ALICE} + moderation_log
    const aDb = adminDb();
    const restrictBatch = writeBatch(aDb);
    restrictBatch.set(doc(aDb, 'restrictions', ALICE), restr());
    restrictBatch.set(doc(aDb, 'restriction_statuses', ALICE), validStatus);
    restrictBatch.set(doc(collection(aDb, 'moderation_log')), {
      action: 'report_restrict_account', targetType: 'user', targetId: ALICE,
      adminId: ADMIN, note: 'Repeated scam listings', createdAt: serverTimestamp()
    });
    await assertSucceeds(restrictBatch.commit());

    // Authenticated buyer sees restriction status, can cancel in_progress/delivered OR confirm delivered, while restricted seller stays blocked
    const aliceStatusSnap = await assertSucceeds(getDoc(doc(db(BOB), 'restriction_statuses', ALICE)));
    expect(aliceStatusSnap.data()?.restricted).toBe(true);
    await assertFails(getDoc(doc(db(BOB), 'restrictions', ALICE)));
    await assertFails(updateDoc(doc(db(ALICE), 'orders', 'o_requested'), { status: 'declined', declinedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(BOB), 'orders', 'o_in_progress'), { status: 'cancelled', cancelledAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(BOB), 'orders', 'o_delivered'), { status: 'completed', completedAt: serverTimestamp(), updatedAt: serverTimestamp() }));

    // Atomic admin lift: batch removes restrictions/{ALICE} + restriction_statuses/{ALICE} + moderation_log
    const liftBatch = writeBatch(aDb);
    liftBatch.delete(doc(aDb, 'restrictions', ALICE));
    liftBatch.delete(doc(aDb, 'restriction_statuses', ALICE));
    liftBatch.set(doc(collection(aDb, 'moderation_log')), {
      action: 'lift_restriction', targetType: 'user', targetId: ALICE,
      adminId: ADMIN, note: 'Resolved', createdAt: serverTimestamp()
    });
    await assertSucceeds(liftBatch.commit());

    const afterLiftSnap = await assertSucceeds(getDoc(doc(db(BOB), 'restriction_statuses', ALICE)));
    expect(afterLiftSnap.exists()).toBe(false);
    // Once lifted, buyer can no longer cancel an accepted order
    await assertFails(updateDoc(doc(db(BOB), 'orders', 'o_accepted'), { status: 'cancelled', cancelledAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
  it('restricted accounts cannot create or change marketplace data', async () => {
    const now = serverTimestamp();
    await assertFails(addDoc(collection(db(DAVE), 'services'), service({ sellerId: DAVE, sellerName: 'Dave', createdAt: now, updatedAt: now })));
    await assertFails(setDoc(doc(db(DAVE), 'conversations', 'alice_dave_svc1'), {
      participantIds: [ALICE, DAVE], participantNames: { alice: 'Alice', dave: 'Dave' }, contextServiceId: 'svc1',
      lastMessage: '', lastSenderId: '', readAt: {}, createdAt: now, updatedAt: now
    }));
    await assertFails(addDoc(collection(db(DAVE), 'orders'), order('requested', { buyerId: DAVE, buyerName: 'Dave', createdAt: now, updatedAt: now })));
    await assertFails(updateDoc(doc(db(DAVE), 'public_profiles', DAVE), { bio: 'x', updatedAt: now }));
    await assertFails(setDoc(doc(db(DAVE), 'reports', 'dave_service_svc1'), { reporterId: DAVE, targetType: 'service', targetId: 'svc1', reason: 'Spam', details: '', createdAt: now, status: 'open' }));
  });
  it('nothing a client writes can grant administrator rights', async () => {
    await assertFails(setDoc(doc(db(BOB), 'users', BOB), { role: 'admin' }));
    await assertFails(setDoc(doc(db(BOB), 'admins', BOB), { admin: true }));
    await assertFails(updateDoc(doc(db(BOB), 'public_profiles', BOB), { role: 'admin', admin: true, updatedAt: serverTimestamp() }));
    await assertFails(getDocs(collection(db(BOB, { admin: false }), 'reports')));
    await assertFails(getDocs(collection(db(BOB, { role: 'admin' }), 'reports')));
  });
});

/* ------------------------------------------------------------------ */
describe('default deny', () => {
  it('unknown and legacy Gaming Hub collections are closed to everyone, including admins', async () => {
    for (const name of ['users', 'wallets', 'matches', 'liveRooms', 'transactions', 'anything']) {
      await assertFails(getDoc(doc(db(BOB), name, 'x')));
      await assertFails(setDoc(doc(db(BOB), name, 'x'), { a: 1 }));
      await assertFails(setDoc(doc(adminDb(), name, 'x'), { a: 1 }));
    }
  });
});
