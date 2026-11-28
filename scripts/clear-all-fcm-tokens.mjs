/**
 * clear-all-fcm-tokens.mjs
 * -----------------------------------------------------------------
 * سكريبت إداري لمسح جميع توكنات FCM من جداول servants و students
 * في Firestore باستخدام صلاحيات Firebase Admin SDK.
 *
 * تشغيل:  node scripts/clear-all-fcm-tokens.mjs
 * -----------------------------------------------------------------
 */

import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const requireFromServer = createRequire(new URL('../server/package.json', import.meta.url));

const { initializeApp, cert } = requireFromServer('firebase-admin/app');
const { getFirestore, FieldValue } = requireFromServer('firebase-admin/firestore');

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  }

  const saPath = path.resolve(__dirname, '../server/service-account.json');
  if (existsSync(saPath)) {
    return JSON.parse(readFileSync(saPath, 'utf-8'));
  }

  throw new Error(
    'Missing Firebase Admin credentials. Set FIREBASE_SERVICE_ACCOUNT env var or place service-account.json in server/.'
  );
}

const serviceAccount = loadServiceAccount();
initializeApp({ credential: cert(serviceAccount) });
const db = getFirestore();

async function clearTokensInCollection(collectionName) {
  console.log(`\n[Scanning] collection: ${collectionName}`);
  const snapshot = await db.collection(collectionName).get();
  let cleared = 0;

  for (const docSnap of snapshot.docs) {
    const data = docSnap.data();
    const hasTokens = Boolean(data.fcmTokens || data.fcmToken);
    if (hasTokens) {
      await docSnap.ref.update({
        fcmTokens: FieldValue.delete(),
        fcmToken: FieldValue.delete(),
      });
      console.log(`  [OK] Cleared: ${docSnap.id} (${data.name || data.email || 'no name'})`);
      cleared++;
    }
  }

  console.log(`[DONE] ${collectionName}: cleared ${cleared} / ${snapshot.size} documents.`);
}

(async () => {
  try {
    await clearTokensInCollection('servants');
    await clearTokensInCollection('students');
    console.log('\n[SUCCESS] All FCM tokens cleared! Ready for a clean start.\n');
    process.exit(0);
  } catch (err) {
    console.error('[ERROR] Could not clear tokens:', err.message || err);
    process.exit(1);
  }
})();
