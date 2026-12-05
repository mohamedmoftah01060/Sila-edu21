/**
 * One-time migration script: populates `users/{provider_id}/payment_access/{student_id}`
 * for all existing `chats` and `classes_enrollments` documents so verified students with an
 * existing chat or enrollment can continue reading `users/{provider_id}/payment/info` after
 * Item 5 security rules are deployed.
 *
 * Usage:
 *   npx tsx scripts/backfill-payment-access.ts --dry-run
 *   npx tsx scripts/backfill-payment-access.ts --apply
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'sila-38c44';
const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d';

const isApply = process.argv.includes('--apply');
const isDryRun = !isApply || process.argv.includes('--dry-run');

type GrantEntry = {
  providerId: string;
  studentId: string;
  sourceType: 'chat' | 'enrollment';
  sourceId: string;
};

async function collectGrantsFromCollection(
  db: FirebaseFirestore.Firestore,
  collectionName: 'chats' | 'classes_enrollments',
  sourceType: 'chat' | 'enrollment',
  grants: Map<string, GrantEntry>
): Promise<number> {
  let scanned = 0;
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  while (true) {
    let q = db.collection(collectionName).orderBy('__name__').limit(400);
    if (lastDoc) {
      q = q.startAfter(lastDoc);
    }
    const snap = await q.get();
    if (snap.empty) break;

    for (const d of snap.docs) {
      scanned += 1;
      const data = d.data();
      const providerId = String(data.provider_id || '').trim();
      const studentId = String(data.student_id || '').trim();
      if (!providerId || !studentId || providerId === studentId) continue;
      const key = `${providerId}__${studentId}`;
      if (!grants.has(key) || sourceType === 'enrollment') {
        grants.set(key, {
          providerId,
          studentId,
          sourceType,
          sourceId: d.id,
        });
      }
    }

    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.size < 400) break;
  }

  return scanned;
}

async function main() {
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });
  const db = getFirestore(app, DATABASE_ID);

  const grants = new Map<string, GrantEntry>();
  const chatsScanned = await collectGrantsFromCollection(db, 'chats', 'chat', grants);
  const enrollmentsScanned = await collectGrantsFromCollection(
    db,
    'classes_enrollments',
    'enrollment',
    grants
  );

  let written = 0;
  if (!isDryRun) {
    const entries = Array.from(grants.values());
    for (let i = 0; i < entries.length; i += 400) {
      const chunk = entries.slice(i, i + 400);
      const batch = db.batch();
      for (const g of chunk) {
        const ref = db
          .collection('users')
          .doc(g.providerId)
          .collection('payment_access')
          .doc(g.studentId);
        batch.set(
          ref,
          {
            provider_id: g.providerId,
            student_id: g.studentId,
            source_type: g.sourceType,
            source_id: g.sourceId,
            created_at: FieldValue.serverTimestamp(),
            updated_at: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
      await batch.commit();
      written += chunk.length;
    }
  }

  console.log(
    JSON.stringify({
      mode: isDryRun ? 'dry-run' : 'apply',
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      chatsScanned,
      enrollmentsScanned,
      uniquePaymentAccessGrants: grants.size,
      written,
    })
  );
}

main().catch((err) => {
  console.error('Failed to backfill payment_access grants:', err);
  process.exit(1);
});
