import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

const PROJECT_ID = 'sila-38c44';

function getStorageHostAndPort(): { host: string; port: number } {
  const raw = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
  const [host, portStr] = raw.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) || 9199 };
}

test('Storage Security Rules Suite (Firebase Storage Emulator)', async (t) => {
  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  const { host, port } = getStorageHostAndPort();

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules: storageRules,
      host,
      port,
    },
  });

  t.after(async () => {
    await testEnv.cleanup();
  });

  await testEnv.clearStorage();

  await t.test(
    'Phase 7 Item 5 (AFTER fix): avatars and profile_attachments block unauthenticated & unverified users while allowing verified users; receipts & subscriptions stay scoped',
    async () => {
      const providerUid = 'p7_st_prov';
      const verifiedViewerUid = 'p7_st_verified';
      const unverifiedViewerUid = 'p7_st_unverified';
      const strangerUid = 'p7_st_stranger';

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminSt = ctx.storage();
        await uploadBytes(
          ref(adminSt, `avatars/${providerUid}/avatar.png`),
          new Uint8Array([1, 2, 3, 4]),
          { contentType: 'image/png' }
        );
        await uploadBytes(
          ref(adminSt, `profile_attachments/${providerUid}/cert.pdf`),
          new Uint8Array([5, 6, 7, 8]),
          { contentType: 'application/pdf' }
        );
        await uploadBytes(
          ref(adminSt, `receipts/${verifiedViewerUid}/rcpt.png`),
          new Uint8Array([9, 10, 11, 12]),
          {
            contentType: 'image/png',
            customMetadata: { allowedUserId: providerUid },
          }
        );
        await uploadBytes(
          ref(adminSt, `subscriptions/${providerUid}/sub.png`),
          new Uint8Array([13, 14, 15, 16]),
          { contentType: 'image/png' }
        );
      });

      const guestSt = testEnv.unauthenticatedContext().storage();
      const unverifiedSt = testEnv
        .authenticatedContext(unverifiedViewerUid, {
          email: 'unverified@example.com',
          email_verified: false,
        })
        .storage();
      const verifiedSt = testEnv
        .authenticatedContext(verifiedViewerUid, {
          email: 'verified@example.com',
          email_verified: true,
        })
        .storage();
      const providerSt = testEnv
        .authenticatedContext(providerUid, {
          email: 'prov@example.com',
          email_verified: true,
        })
        .storage();
      const strangerSt = testEnv
        .authenticatedContext(strangerUid, {
          email: 'stranger@example.com',
          email_verified: true,
        })
        .storage();

      // Unauthenticated user CANNOT read avatars or profile_attachments
      await assertFails(getBytes(ref(guestSt, `avatars/${providerUid}/avatar.png`)));
      await assertFails(getBytes(ref(guestSt, `profile_attachments/${providerUid}/cert.pdf`)));

      // Unverified authenticated user CANNOT read avatars or profile_attachments (PERMISSION_DENIED)
      await assertFails(getBytes(ref(unverifiedSt, `avatars/${providerUid}/avatar.png`)));
      await assertFails(
        getBytes(ref(unverifiedSt, `profile_attachments/${providerUid}/cert.pdf`))
      );

      // Verified authenticated user CAN read avatars and profile_attachments
      const avatarBytes = await assertSucceeds(
        getBytes(ref(verifiedSt, `avatars/${providerUid}/avatar.png`))
      );
      assert.equal(avatarBytes.byteLength, 4);
      const certBytes = await assertSucceeds(
        getBytes(ref(verifiedSt, `profile_attachments/${providerUid}/cert.pdf`))
      );
      assert.equal(certBytes.byteLength, 4);

      // Receipts stay scoped to uploader + allowedUserId metadata
      await assertFails(getBytes(ref(strangerSt, `receipts/${verifiedViewerUid}/rcpt.png`)));
      await assertSucceeds(getBytes(ref(providerSt, `receipts/${verifiedViewerUid}/rcpt.png`)));

      // Subscriptions receipts stay scoped to owner/admin
      await assertFails(getBytes(ref(strangerSt, `subscriptions/${providerUid}/sub.png`)));
      await assertSucceeds(getBytes(ref(providerSt, `subscriptions/${providerUid}/sub.png`)));
    }
  );

  await t.test(
    'Phase 7 Item 8 (AFTER fix): custom claims (admin=true / role=super_admin) grant Storage admin read access without hardcoded email',
    async () => {
      const targetUid = 'p7_st_claim_target';
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminSt = ctx.storage();
        await uploadBytes(
          ref(adminSt, `subscriptions/${targetUid}/receipt.png`),
          new Uint8Array([21, 22, 23, 24]),
          { contentType: 'image/png' }
        );
      });

      const claimsAdminSt = testEnv
        .authenticatedContext('p7_st_claims_admin', {
          email: 'delegated_admin@example.com',
          email_verified: true,
          admin: true,
          role: 'super_admin',
        })
        .storage();

      const unverifiedClaimsAdminSt = testEnv
        .authenticatedContext('p7_st_claims_admin_unv', {
          email: 'unverified_admin@example.com',
          email_verified: false,
          admin: true,
          role: 'super_admin',
        })
        .storage();

      const bytes = await assertSucceeds(
        getBytes(ref(claimsAdminSt, `subscriptions/${targetUid}/receipt.png`))
      );
      assert.equal(bytes.byteLength, 4);

      await assertFails(
        getBytes(ref(unverifiedClaimsAdminSt, `subscriptions/${targetUid}/receipt.png`))
      );
    }
  );
});
