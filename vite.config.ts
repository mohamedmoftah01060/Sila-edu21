import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {
  generateDeltaManifestFromDir,
  writeManifestBundleFiles,
} from './scripts/generate-delta-manifest.mjs';

const APP_VERSION = '1.1.0';

export default defineConfig(() => {
  const buildId = `${APP_VERSION}-${Date.now()}`;
  const builtAt = new Date().toISOString();
  const minNativeVersion = process.env.DELTA_MIN_NATIVE_VERSION || APP_VERSION;
  const maxNativeVersion = process.env.DELTA_MAX_NATIVE_VERSION || undefined;
  const rolloutPercentage = Number(process.env.DELTA_ROLLOUT_PERCENT ?? 100);

  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('lucide-react') || id.includes('motion')) return 'vendor-ui';
            if (id.includes('react-dom') || id.includes(`${path.sep}react${path.sep}`)) {
              return 'vendor-react';
            }
            return 'vendor-deps';
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'sila-version-and-delta-manifest',
        configureServer(server) {
          const makeDevDeltaManifest = () => {
            const publicDir = path.resolve(__dirname, 'public');
            const manifest = generateDeltaManifestFromDir({
              dir: publicDir,
              version: APP_VERSION,
              buildId,
              builtAt,
              minNativeVersion,
              maxNativeVersion,
              rolloutPercentage,
            });
            const indexHtmlPath = path.resolve(__dirname, 'index.html');
            if (fs.existsSync(indexHtmlPath)) {
              const buf = fs.readFileSync(indexHtmlPath);
              const filesMap = manifest.files as Record<string, { hash: string; size: number }>;
              filesMap['/index.html'] = {
                hash: crypto.createHash('sha256').update(buf).digest('hex'),
                size: buf.byteLength,
              };
              manifest.totalSize += buf.byteLength;
              manifest.fileCount = Object.keys(filesMap).length;
            }
            return manifest;
          };

          server.middlewares.use('/version.json', (_req, res) => {
            try {
              const deltaManifest = makeDevDeltaManifest();
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store');
              res.end(
                JSON.stringify(
                  {
                    version: APP_VERSION,
                    buildId,
                    builtAt,
                    deltaManifestUrl: '/delta-manifest.json',
                    minNativeVersion: deltaManifest.minNativeVersion,
                    rolloutPercentage: deltaManifest.rolloutPercentage,
                    totalSize: deltaManifest.totalSize,
                    fileCount: deltaManifest.fileCount,
                  },
                  null,
                  2
                )
              );
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({error: err instanceof Error ? err.message : String(err)}));
            }
          });

          server.middlewares.use('/delta-manifest.json', (_req, res) => {
            try {
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify(makeDevDeltaManifest(), null, 2));
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({error: err instanceof Error ? err.message : String(err)}));
            }
          });
        },
        // Copies src/assets into dist/ first, then generates signed delta-manifest.json & version.json
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;

          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          const deltaManifest = generateDeltaManifestFromDir({
            dir: distDir,
            version: APP_VERSION,
            buildId,
            builtAt,
            minNativeVersion,
            maxNativeVersion,
            rolloutPercentage,
          });
          writeManifestBundleFiles(distDir, deltaManifest);
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
