import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

export const EXCLUDED_MANIFEST_FILES = new Set([
  '/sw.js',
  '/version.json',
  '/delta-manifest.json',
]);

export function walkFilesRecursively(rootDir, currentDir = rootDir) {
  if (!fs.existsSync(currentDir)) return [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const collected = [];
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkFilesRecursively(rootDir, fullPath));
    } else if (entry.isFile()) {
      collected.push(fullPath);
    }
  }
  return collected;
}

/**
 * Produces a deterministic canonical string over the signed manifest fields
 * so both Node.js (CI) and Web Crypto / Android Java compute identical bytes.
 */
export function buildCanonicalSigningPayload(manifest) {
  const sortedFiles = {};
  for (const key of Object.keys(manifest.files || {}).sort()) {
    const entry = manifest.files[key];
    sortedFiles[key] = {
      hash: String(entry.hash).toLowerCase(),
      size: Number(entry.size),
    };
  }
  return JSON.stringify({
    version: String(manifest.version),
    buildId: String(manifest.buildId),
    builtAt: String(manifest.builtAt || ''),
    algorithm: 'sha256',
    minNativeVersion: String(manifest.minNativeVersion || '1.0.0'),
    maxNativeVersion: manifest.maxNativeVersion ? String(manifest.maxNativeVersion) : null,
    rolloutPercentage: Number(manifest.rolloutPercentage ?? 100),
    totalSize: Number(manifest.totalSize),
    fileCount: Number(manifest.fileCount),
    files: sortedFiles,
  });
}

export function signCanonicalManifest(canonicalPayload, privateKeyPem) {
  if (!privateKeyPem || typeof privateKeyPem !== 'string') return undefined;
  const normalizedPem = privateKeyPem
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();

  if (
    !normalizedPem ||
    !normalizedPem.includes('-----BEGIN') ||
    !normalizedPem.includes('-----END')
  ) {
    return undefined;
  }

  try {
    const keyObj = crypto.createPrivateKey({ key: normalizedPem, format: 'pem' });
    const signer = crypto.createSign('SHA256');
    signer.update(canonicalPayload, 'utf8');
    signer.end();
    return signer.sign({ key: keyObj, dsaEncoding: 'der' }, 'base64');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[delta-manifest] Skipping manifest signature (invalid ECDSA PEM key): ${msg}`);
    return undefined;
  }
}

function normalizeSemverOrFallback(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim().replace(/^['"]|['"]$/g, '').replace(/^v/i, '');
  if (/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(clean)) {
    return clean;
  }
  return fallback;
}

export function generateDeltaManifestFromDir(options) {
  const {
    dir,
    version = '1.1.0',
    buildId = `${version}-${Date.now()}`,
    builtAt = new Date().toISOString(),
    minNativeVersion: rawMinNative = process.env.DELTA_MIN_NATIVE_VERSION || version,
    maxNativeVersion: rawMaxNative = process.env.DELTA_MAX_NATIVE_VERSION || undefined,
    rolloutPercentage: rawRollout = Number(process.env.DELTA_ROLLOUT_PERCENT ?? 100),
    privateKeyPem = process.env.DELTA_SIGNING_PRIVATE_KEY || '',
  } = options;

  const minNativeVersion = normalizeSemverOrFallback(rawMinNative, version);
  const maxNativeVersion = normalizeSemverOrFallback(rawMaxNative, undefined);

  const rolloutPercentage = Math.max(
    1,
    Math.min(100, Number.isFinite(rawRollout) ? Math.round(rawRollout) : 100)
  );

  const files = {};
  let totalSize = 0;

  const absolutePaths = walkFilesRecursively(dir).sort();
  for (const absPath of absolutePaths) {
    const relPosix = '/' + path.relative(dir, absPath).split(path.sep).join('/');
    if (EXCLUDED_MANIFEST_FILES.has(relPosix) || relPosix.endsWith('.map')) {
      continue;
    }
    const buf = fs.readFileSync(absPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    files[relPosix] = {
      hash,
      size: buf.byteLength,
    };
    totalSize += buf.byteLength;
  }

  const manifest = {
    version,
    buildId,
    builtAt,
    algorithm: 'sha256',
    minNativeVersion,
    ...(maxNativeVersion ? { maxNativeVersion } : {}),
    rolloutPercentage,
    totalSize,
    fileCount: Object.keys(files).length,
    files,
  };

  const canonical = buildCanonicalSigningPayload(manifest);
  const signature = signCanonicalManifest(canonical, privateKeyPem);
  if (signature) {
    manifest.signatureAlg = 'ECDSA-P256-SHA256-DER';
    manifest.signature = signature;
  }

  return manifest;
}

export function writeManifestBundleFiles(dir, manifest) {
  if (!fs.existsSync(dir)) {
    throw new Error(`Target build directory does not exist: ${dir}`);
  }
  fs.writeFileSync(
    path.join(dir, 'delta-manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'version.json'),
    JSON.stringify(
      {
        version: manifest.version,
        buildId: manifest.buildId,
        builtAt: manifest.builtAt,
        deltaManifestUrl: '/delta-manifest.json',
        minNativeVersion: manifest.minNativeVersion,
        ...(manifest.maxNativeVersion ? { maxNativeVersion: manifest.maxNativeVersion } : {}),
        rolloutPercentage: manifest.rolloutPercentage,
        totalSize: manifest.totalSize,
        fileCount: manifest.fileCount,
      },
      null,
      2
    ),
    'utf8'
  );
}

// CLI execution entrypoint:
// node scripts/generate-delta-manifest.mjs --dir dist --version 1.1.0 --rollout 25 --min-native 1.1.0
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
  };

  const dir = path.resolve(process.cwd(), getArg('--dir', 'dist'));
  const pkgPath = path.resolve(process.cwd(), 'package.json');
  const pkgVersion = fs.existsSync(pkgPath)
    ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || '1.1.0'
    : '1.1.0';

  const version = getArg('--version', process.env.npm_package_version || pkgVersion);
  const buildId = getArg('--build-id', `${version}-${Date.now()}`);
  const minNativeVersion = getArg(
    '--min-native',
    process.env.DELTA_MIN_NATIVE_VERSION || version
  );
  const maxNativeVersion = getArg(
    '--max-native',
    process.env.DELTA_MAX_NATIVE_VERSION || undefined
  );
  const rolloutPercentage = Number(
    getArg('--rollout', String(process.env.DELTA_ROLLOUT_PERCENT ?? 100))
  );

  const manifest = generateDeltaManifestFromDir({
    dir,
    version,
    buildId,
    minNativeVersion,
    maxNativeVersion,
    rolloutPercentage,
  });
  writeManifestBundleFiles(dir, manifest);
  console.log(
    `[delta-manifest] Generated ${manifest.fileCount} files (${manifest.totalSize} bytes), rollout=${manifest.rolloutPercentage}%, signed=${Boolean(manifest.signature)}`
  );
}
