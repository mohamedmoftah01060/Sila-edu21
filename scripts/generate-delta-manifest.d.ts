export interface GeneratedDeltaManifestFileEntry {
  hash: string;
  size: number;
}

export interface GeneratedDeltaManifest {
  version: string;
  buildId: string;
  builtAt: string;
  algorithm: 'sha256';
  minNativeVersion: string;
  maxNativeVersion?: string;
  rolloutPercentage: number;
  totalSize: number;
  fileCount: number;
  files: Record<string, GeneratedDeltaManifestFileEntry>;
  signatureAlg?: string;
  signature?: string;
}

export function buildCanonicalSigningPayload(manifest: GeneratedDeltaManifest): string;

export function generateDeltaManifestFromDir(options: {
  dir: string;
  version?: string;
  buildId?: string;
  builtAt?: string;
  minNativeVersion?: string;
  maxNativeVersion?: string;
  rolloutPercentage?: number;
  privateKeyPem?: string;
}): GeneratedDeltaManifest;

export function writeManifestBundleFiles(dir: string, manifest: GeneratedDeltaManifest): void;
