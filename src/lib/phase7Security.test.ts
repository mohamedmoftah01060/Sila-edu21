import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  buildCanonicalSigningPayload,
  verifyManifestSignature,
  type DeltaManifest,
} from './deltaUpdater';
import { signCanonicalManifest } from '../../scripts/generate-delta-manifest.mjs';

function makeManifest(): DeltaManifest {
  return {
    version: '1.1.0',
    buildId: '1.1.0-1700000000000',
    builtAt: '2026-12-05T00:00:00.000Z',
    algorithm: 'sha256',
    minNativeVersion: '1.1.0',
    rolloutPercentage: 100,
    totalSize: 1024,
    fileCount: 2,
    files: {
      '/index.html': { hash: 'a'.repeat(64), size: 512 },
      '/assets/main.js': { hash: 'b'.repeat(64), size: 512 },
    },
  };
}

test('Phase 7 Item 6: verifyManifestSignature fails closed in production when VITE_DELTA_PUBLIC_KEY is missing', async () => {
  const unsigned = makeManifest();

  // Prod build + missing key MUST fail closed (BEFORE fix this returned { valid: true, enforced: false })
  const prodMissing = await verifyManifestSignature(unsigned, '', { isProd: true });
  assert.equal(prodMissing.valid, false);
  assert.equal(prodMissing.enforced, true);
  assert.match(prodMissing.reason || '', /fail-closed/i);

  // Dev build + missing key allows local iteration without key
  const devMissing = await verifyManifestSignature(unsigned, '', { isProd: false });
  assert.equal(devMissing.valid, true);
  assert.equal(devMissing.enforced, false);
});

test('Phase 7 Item 6: verifyManifestSignature accepts valid ECDSA P-256 signature and rejects unsigned/tampered manifests', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const manifest = makeManifest();
  const canonical = buildCanonicalSigningPayload(manifest);
  const sig = signCanonicalManifest(canonical, privateKey);
  assert.ok(sig);

  const signedManifest: DeltaManifest = {
    ...manifest,
    signatureAlg: 'ECDSA-P256-SHA256-DER',
    signature: sig,
  };

  const validRes = await verifyManifestSignature(signedManifest, publicKey, { isProd: true });
  assert.equal(validRes.valid, true);
  assert.equal(validRes.enforced, true);

  // Missing signature when key IS present -> rejected
  const unsignedRes = await verifyManifestSignature(manifest, publicKey, { isProd: true });
  assert.equal(unsignedRes.valid, false);
  assert.equal(unsignedRes.enforced, true);

  // Tampered file hash -> rejected
  const tampered: DeltaManifest = {
    ...signedManifest,
    files: {
      ...signedManifest.files,
      '/assets/main.js': { hash: 'f'.repeat(64), size: 512 },
    },
  };
  const tamperedRes = await verifyManifestSignature(tampered, publicKey, { isProd: true });
  assert.equal(tamperedRes.valid, false);
  assert.equal(tamperedRes.enforced, true);
});

test('Phase 7 Item 7: AndroidManifest, release build.gradle, and proguard-rules enforce allowBackup=false, R8 minify, and env-var release signing', () => {
  const root = process.cwd();
  const manifestXml = fs.readFileSync(
    path.join(root, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.match(manifestXml, /android:allowBackup="false"/);
  assert.doesNotMatch(manifestXml, /android:allowBackup="true"/);

  const buildGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  assert.match(buildGradle, /minifyEnabled\s+true/);
  assert.match(buildGradle, /shrinkResources\s+true/);
  assert.match(buildGradle, /ANDROID_KEYSTORE_PATH/);
  assert.match(buildGradle, /ANDROID_KEYSTORE_PASSWORD/);
  assert.match(buildGradle, /ANDROID_KEY_ALIAS/);
  assert.match(buildGradle, /ANDROID_KEY_PASSWORD/);

  const proguardRules = fs.readFileSync(path.join(root, 'android/app/proguard-rules.pro'), 'utf8');
  assert.match(proguardRules, /com\.getcapacitor\.\*\*/);
  assert.match(proguardRules, /JavascriptInterface/);
  assert.match(proguardRules, /com\.sila\.edu\.\*\*/);
  assert.match(proguardRules, /com\.google\.firebase\.\*\*/);
});
