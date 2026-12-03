#!/usr/bin/env node
/**
 * Grants or revokes the trusted `admin` custom claim on a GameMarket account.
 *
 * This is the ONLY supported way to create an administrator. Firestore Security Rules
 * trust `request.auth.token.admin == true`; nothing a client writes can set it.
 *
 * Run it locally, from a trusted machine, never from the browser or CI logs:
 *
 *   npm install --no-save firebase-admin
 *   export GOOGLE_APPLICATION_CREDENTIALS=/secure/path/gamemarket-service-account.json
 *   node scripts/set-admin-claim.mjs admin@example.com          # grant
 *   node scripts/set-admin-claim.mjs admin@example.com --revoke # revoke
 *
 * The service-account key must belong to project gamemarket-72f54 and must NEVER be
 * committed to the repository. The user must sign out and in again (or wait up to an
 * hour) for the new claim to appear in their ID token.
 * Custom claims through the Admin SDK are available on the Spark plan.
 */
const PROJECT_ID = 'gamemarket-72f54';

const [email, flag] = process.argv.slice(2);
if (!email || email.startsWith('--')) {
  console.error('Usage: node scripts/set-admin-claim.mjs <email> [--revoke]');
  process.exit(2);
}

let admin;
try {
  admin = (await import('firebase-admin')).default;
} catch {
  console.error('firebase-admin is not installed. Run: npm install --no-save firebase-admin');
  process.exit(2);
}

admin.initializeApp({ projectId: PROJECT_ID });
const auth = admin.auth();

try {
  const user = await auth.getUserByEmail(email);
  const claims = { ...(user.customClaims ?? {}) };
  if (flag === '--revoke') delete claims.admin; else claims.admin = true;
  await auth.setCustomUserClaims(user.uid, claims);
  console.log(`${flag === '--revoke' ? 'Revoked' : 'Granted'} admin claim for ${email} (uid ${user.uid}) in ${PROJECT_ID}.`);
  console.log('Ask the user to sign out and back in so the new token is issued.');
} catch (error) {
  console.error('Failed:', error.message);
  process.exit(1);
}
