/**
 * One-time migration script: strips the `email` field from all `usernames/{username}`
 * documents so public username docs contain zero email addresses.
 *
 * Usage:
 *   npx tsx scripts/strip-username-emails.ts --dry-run
 *   npx tsx scripts/strip-username-emails.ts --apply
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'sila-38c44';
const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d';

const isApply = process.argv.includes('--apply');
const isDryRun = !isApply || process.argv.includes('--dry-run');

async function main() {
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });
  const db = getFirestore(app, DATABASE_ID);

  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  let scanned = 0;
  let needsStrip = 0;
  let stripped = 0;

  while (true) {
    let q = db.collection('usernames').orderBy('__name__').limit(400);
    if (lastDoc) {
      q = q.startAfter(lastDoc);
    }
    const snap = await q.get();
    if (snap.empty) break;

    const batch = db.batch();
    let batchCount = 0;

    for (const d of snap.docs) {
      scanned += 1;
      const data = d.data();
      if ('email' in data) {
        needsStrip += 1;
        if (!isDryRun) {
          batch.update(d.ref, {
            email: FieldValue.delete(),
            updated_at: FieldValue.serverTimestamp(),
          });
          batchCount += 1;
        }
      }
    }

    if (!isDryRun && batchCount > 0) {
      await batch.commit();
      stripped += batchCount;
    }

    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < 400) break;
  }

  console.log(
    JSON.stringify({
      mode: isDryRun ? 'dry-run' : 'apply',
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      scanned,
      docsWithEmail: needsStrip,
      stripped,
    })
  );
}

main().catch((err) => {
  console.error('Failed to strip username emails:', err);
  process.exit(1);
});
