/**
 * One-time admin provisioning script: assigns `{ admin: true, role: 'super_admin' }`
 * Firebase Auth custom claims to a target user (by `--uid` or `--email`), creates/updates
 * `admins/{uid}`, and promotes `users/{uid}.role` to `'super_admin'`.
 *
 * Usage:
 *   npx tsx scripts/set-admin-claim.ts --email admin@example.com --dry-run
 *   npx tsx scripts/set-admin-claim.ts --email admin@example.com --apply
 *   npx tsx scripts/set-admin-claim.ts --uid <UID> --apply
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'sila-38c44';
const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d';

function getArgValue(flag: string): string {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? String(process.argv[idx + 1]).trim() : '';
}

const isApply = process.argv.includes('--apply');
const isDryRun = !isApply || process.argv.includes('--dry-run');
const targetUidArg = getArgValue('--uid');
const targetEmailArg = getArgValue('--email').toLowerCase();

async function main() {
  if (!targetUidArg && !targetEmailArg) {
    throw new Error('Provide either --uid <UID> or --email <EMAIL>.');
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });
  const auth = getAuth(app);
  const db = getFirestore(app, DATABASE_ID);

  const userRecord = targetUidArg
    ? await auth.getUser(targetUidArg)
    : await auth.getUserByEmail(targetEmailArg);

  const nextClaims = {
    ...(userRecord.customClaims ?? {}),
    admin: true,
    role: 'super_admin',
  };

  if (!isDryRun) {
    await auth.setCustomUserClaims(userRecord.uid, nextClaims);
    await db
      .collection('admins')
      .doc(userRecord.uid)
      .set(
        {
          uid: userRecord.uid,
          email: (userRecord.email || '').toLowerCase(),
          role: 'super_admin',
          granted_by: 'set-admin-claim.ts',
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    await db
      .collection('users')
      .doc(userRecord.uid)
      .set(
        {
          uid: userRecord.uid,
          role: 'super_admin',
          is_verified: true,
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  }

  console.log(
    JSON.stringify({
      mode: isDryRun ? 'dry-run' : 'apply',
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      uid: userRecord.uid,
      email: userRecord.email || null,
      emailVerified: userRecord.emailVerified,
      nextClaims,
    })
  );
}

main().catch((err) => {
  console.error('Failed to set admin custom claims:', err);
  process.exit(1);
});
