import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import rawConfig from '../../firebase-applet-config.json';

const env = import.meta.env;
const projectId = env.VITE_FIREBASE_PROJECT_ID || rawConfig.projectId;
const databaseId = env.VITE_FIRESTORE_DATABASE_ID || rawConfig.firestoreDatabaseId || '(default)';
const forbiddenProject = 'gen-lang-client-0739137370';
const forbiddenDatabase = 'ai-studio-8778ddbf-41a9-4f4f-9a96-7d6596b15a09';

if (!projectId || projectId === forbiddenProject || databaseId === forbiddenDatabase) {
  throw new Error('GameMarket Firebase isolation check failed. Verify the project and database configuration.');
}

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || rawConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || rawConfig.authDomain,
  projectId,
  appId: env.VITE_FIREBASE_APP_ID || rawConfig.appId,
  storageBucket: rawConfig.storageBucket,
  messagingSenderId: rawConfig.messagingSenderId
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);
export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.appId && !String(firebaseConfig.apiKey).includes('PENDING'));
}
