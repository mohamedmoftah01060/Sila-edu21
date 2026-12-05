declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD_ID__: string | undefined;

export const APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.1.0';

export const APP_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : APP_VERSION;

function parseSemverParts(ver: string): number[] {
  const clean = String(ver || '0.0.0')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0];
  const parts = clean.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

/**
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

export interface ServerVersionManifest {
  version: string;
  buildId: string;
  builtAt?: string;
  deltaManifestUrl?: string;
  totalSize?: number;
  fileCount?: number;
}

export async function fetchWebServerVersion(): Promise<ServerVersionManifest | null> {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ServerVersionManifest>;
    if (!data || typeof data.buildId !== 'string' || typeof data.version !== 'string') {
      return null;
    }
    return {
      version: data.version,
      buildId: data.buildId,
      builtAt: data.builtAt,
      deltaManifestUrl: data.deltaManifestUrl,
      totalSize: data.totalSize,
      fileCount: data.fileCount,
    };
  } catch {
    return null;
  }
}

export async function applyWebAppReloadUpdate(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update()));
    }
  } catch {
    // Ignore storage cleanup restrictions
  }
  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
}
