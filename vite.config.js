import { cpSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { askDalia } from './server/geniusLoci.js';

function geniusLociPlugin(env) {
  for (const key of ['OPENROUTER_API_KEY', 'OPENROUTER_MODEL']) {
    if (env[key]) process.env[key] = env[key];
  }
  return {
    name: 'genius-loci',
    configureServer(server) {
      server.middlewares.use('/api/genius-loci', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', async () => {
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            const result = await askDalia(body);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(result));
          } catch (error) {
            const message = error instanceof Error ? error.message : 'No se pudo consultar la dalia.';
            const missing = message.startsWith('Faltan') || message.startsWith('El archivo no tiene');
            res.statusCode = missing ? 400 : 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: message }));
          }
        });
      });
    },
  };
}

const publicDirectory = fileURLToPath(new URL('./public', import.meta.url));
const pagesAssetLimit = 25 * 1024 * 1024;

export default defineConfig(({ mode }) => {
  const pages = mode === 'pages';
  const scanBaseUrl = loadEnv(mode, process.cwd()).VITE_SCAN_BASE_URL
    || 'https://pub-3f7a9fbf14b84bf0badad434cb019824.r2.dev';

  return {
    plugins: [
      react(),
      geniusLociPlugin(loadEnv(mode, process.cwd(), '')),
      ...(pages ? [{
        name: 'pages-public-assets',
        apply: 'build',
        writeBundle({ dir }) {
          cpSync(publicDirectory, dir, {
            recursive: true,
            filter(source) {
              const entry = statSync(source);
              return entry.isDirectory() || entry.size <= pagesAssetLimit;
            },
          });
        },
      }] : []),
    ],
    define: {
      'import.meta.env.VITE_SCAN_BASE_URL': JSON.stringify(scanBaseUrl),
    },
    server: {
      port: 3002,
      strictPort: true,
      proxy: {
        '/scans': {
          target: scanBaseUrl.replace(/\/+$/, ''),
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/scans/, ''),
        },
        '/api/n8n': {
          target: 'http://127.0.0.1:5678',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/n8n/, ''),
        },
      },
    },
    base: './',
    build: {
      copyPublicDir: !pages,
      outDir: pages ? 'dist/pages' : 'dist/client',
      emptyOutDir: true,
      assetsInlineLimit: 0,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/]react(?:-dom)?[\\/]/ },
              { name: 'splat-viewer', test: /node_modules[\\/]three[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
