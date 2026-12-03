#!/usr/bin/env node
/**
 * Idempotent migration script: backfills `restriction_statuses/{uid}` from existing
 * `restrictions/{uid}` documents in the GameMarket Firebase project (`gamemarket-72f54`).
 *
 * Security & Spark safety:
 *  - Uses Firebase Admin SDK ONLY (never client Firestore permissions).
 *  - Defaults to DRY RUN (zero writes). Explicit `--apply` is required to write.
 *  - Verifies the configured project is `gamemarket-72f54` before reading/writing.
 *  - Writes ONLY `{ restricted: true, updatedAt: FieldValue.serverTimestamp() }` — never
 *    copies moderation reasons, admin UIDs, or private fields.
 *  - Never deletes orphan `restriction_statuses` documents automatically; reports them.
 *
 * Usage on a trusted operator machine (never commit service-account keys):
 *
 *   npm install --no-save firebase-admin
 *   export GOOGLE_APPLICATION_CREDENTIALS=/secure/path/gamemarket-72f54-service-account.json
 *   node scripts/backfill-restriction-statuses.mjs           # dry run (default)
 *   node scripts/backfill-restriction-statuses.mjs --apply   # apply missing/repair writes
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const EXPECTED_PROJECT_ID = 'gamemarket-72f54';
export const PAGE_SIZE = 200;
export const WRITE_BATCH_LIMIT = 400;

/**
 * @param {string[]} argv
 * @returns {{ apply: boolean }}
 */
export function parseMigrationArgs(argv) {
  let apply = false;
  for (const arg of argv) {
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else throw new Error(`Unknown argument "${arg}". Supported flags: --dry-run (default), --apply.`);
  }
  return { apply };
}

/**
 * @param {{ projectId?: string; firestoreDatabaseId?: string } | null | undefined} config
 * @param {{ project_id?: string } | null | undefined} [credentialJson]
 * @returns {{ projectId: string; databaseId: string }}
 */
export function verifyTargetProject(config, credentialJson = null) {
  if (!config || config.projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `Refusing to run: firebase-applet-config.json projectId is "${config?.projectId ?? 'missing'}", expected "${EXPECTED_PROJECT_ID}".`
    );
  }
  if (credentialJson && credentialJson.project_id && credentialJson.project_id !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `Refusing to run: GOOGLE_APPLICATION_CREDENTIALS project_id is "${credentialJson.project_id}", expected "${EXPECTED_PROJECT_ID}".`
    );
  }
  const databaseId =
    typeof config.firestoreDatabaseId === 'string' && config.firestoreDatabaseId.trim()
      ? config.firestoreDatabaseId.trim()
      : '(default)';
  return { projectId: config.projectId, databaseId };
}

/**
 * Classifies an existing `restriction_statuses/{uid}` snapshot data object.
 * Requires exact schema `{ restricted: true, updatedAt: <present> }`.
 * @param {Record<string, unknown> | null | undefined} data
 * @returns {'missing' | 'repair' | 'correct'}
 */
export function classifyRestrictionStatus(data) {
  if (!data || typeof data !== 'object') return 'missing';
  const keys = Object.keys(data);
  if (keys.length !== 2 || !keys.includes('restricted') || !keys.includes('updatedAt')) {
    return 'repair';
  }
  if (data.restricted !== true || !data.updatedAt) {
    return 'repair';
  }
  return 'correct';
}

function readJsonFileSafe(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read ${label} at ${filePath}: ${err.message}`);
  }
}

export async function runMigration(argv = process.argv.slice(2)) {
  const { apply } = parseMigrationArgs(argv);

  const configPath = resolve(process.cwd(), 'firebase-applet-config.json');
  const appletConfig = readJsonFileSafe(configPath, 'firebase-applet-config.json');

  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (!credPath && !emulatorHost) {
    throw new Error(
      'Missing GOOGLE_APPLICATION_CREDENTIALS. Export the path to your local gamemarket-72f54 service-account JSON before running.'
    );
  }
  const credMeta = credPath ? readJsonFileSafe(resolve(credPath), 'GOOGLE_APPLICATION_CREDENTIALS') : null;
  const { projectId, databaseId } = verifyTargetProject(appletConfig, credMeta);

  let appMod;
  let fsMod;
  try {
    appMod = await import('firebase-admin/app');
    fsMod = await import('firebase-admin/firestore');
  } catch {
    throw new Error('firebase-admin is not installed. Run: npm install --no-save firebase-admin');
  }

  const { initializeApp, getApps, getApp } = appMod;
  const { FieldPath, FieldValue, getFirestore } = fsMod;

  const app = getApps().length ? getApp() : initializeApp({ projectId });
  const db = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);

  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    projectId,
    databaseId,
    existingRestrictions: 0,
    correctStatuses: 0,
    missingStatuses: 0,
    repairStatuses: 0,
    migratedStatuses: 0,
    orphanStatuses: [],
    failures: []
  };

  const pendingWrites = [];

  // 1. Paginate through all `restrictions/{uid}` documents in batches.
  let lastRestrictionDoc = null;
  for (;;) {
    let q = db.collection('restrictions').orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    if (lastRestrictionDoc) q = q.startAfter(lastRestrictionDoc);
    const snap = await q.get();
    if (snap.empty) break;

    report.existingRestrictions += snap.size;
    const statusRefs = snap.docs.map(d => db.collection('restriction_statuses').doc(d.id));
    const statusSnaps = statusRefs.length ? await db.getAll(...statusRefs) : [];

    for (let i = 0; i < snap.docs.length; i++) {
      const uid = snap.docs[i].id;
      const statusSnap = statusSnaps[i];
      const state = classifyRestrictionStatus(statusSnap?.exists ? statusSnap.data() : undefined);
      if (state === 'correct') {
        report.correctStatuses++;
      } else if (state === 'missing') {
        report.missingStatuses++;
        pendingWrites.push(uid);
      } else {
        report.repairStatuses++;
        pendingWrites.push(uid);
      }
    }

    lastRestrictionDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }

  // 2. Apply missing / repair writes in bounded batches when --apply is set.
  if (apply && pendingWrites.length > 0) {
    for (let i = 0; i < pendingWrites.length; i += WRITE_BATCH_LIMIT) {
      const chunk = pendingWrites.slice(i, i + WRITE_BATCH_LIMIT);
      const batch = db.batch();
      for (const uid of chunk) {
        batch.set(db.collection('restriction_statuses').doc(uid), {
          restricted: true,
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      try {
        await batch.commit();
        report.migratedStatuses += chunk.length;
      } catch (err) {
        for (const uid of chunk) {
          report.failures.push({ uid, error: err?.message ?? 'Unknown batch error' });
        }
      }
    }
  }

  // 3. Paginate through `restriction_statuses` to detect orphan docs without deleting them.
  let lastStatusDoc = null;
  for (;;) {
    let q = db.collection('restriction_statuses').orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    if (lastStatusDoc) q = q.startAfter(lastStatusDoc);
    const snap = await q.get();
    if (snap.empty) break;

    const restrictionRefs = snap.docs.map(d => db.collection('restrictions').doc(d.id));
    const restrictionSnaps = restrictionRefs.length ? await db.getAll(...restrictionRefs) : [];
    for (let i = 0; i < snap.docs.length; i++) {
      if (!restrictionSnaps[i]?.exists) {
        report.orphanStatuses.push(snap.docs[i].id);
      }
    }

    lastStatusDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }

  return report;
}

const isDirectRun =
  Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  runMigration()
    .then(report => {
      console.log(`GameMarket restriction_statuses migration (${report.mode})`);
      console.log(`Project: ${report.projectId} · Database: ${report.databaseId}`);
      console.log(`- Existing restrictions:        ${report.existingRestrictions}`);
      console.log(`- Correct status documents:     ${report.correctStatuses}`);
      console.log(`- Missing status documents:     ${report.missingStatuses}`);
      console.log(`- Documents requiring repair:   ${report.repairStatuses}`);
      console.log(`- Documents migrated:           ${report.migratedStatuses}`);
      console.log(`- Orphan status documents:      ${report.orphanStatuses.length}`);
      if (report.orphanStatuses.length > 0) {
        console.log(`  Orphan UIDs (not deleted automatically; review manually): ${report.orphanStatuses.join(', ')}`);
      }
      console.log(`- Failures:                     ${report.failures.length}`);
      if (report.failures.length > 0) {
        for (const f of report.failures) console.error(`  Failed ${f.uid}: ${f.error}`);
        process.exit(1);
      }
      if (report.mode === 'DRY_RUN' && (report.missingStatuses > 0 || report.repairStatuses > 0)) {
        console.log('Dry run only — no writes performed. Re-run with --apply to migrate.');
      }
    })
    .catch(err => {
      console.error('Migration aborted:', err.message);
      process.exit(2);
    });
}
