import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { preloadScript } from './preloadScript';

/** Must equal LOCK_NAME in src/runtime/runtime.ts (checked by tests/unit/preloadScript.test.ts). */
export const DB_LOCK = 'the-tontine-ledger';
import { defineConfig } from 'vitest/config';

/*
 * Core imports `node:crypto` and `node:url`; the page gets browser adapters
 * instead (design T1). Vitest loads this same file, so every App test runs
 * Core through the adapters too. Core's own suite is unaffected.
 */
const adapter = (file: string) => fileURLToPath(new URL(`./src/platform/${file}`, import.meta.url));

/*
 * PGlite only asks for its wasm and data files once its own code has been
 * downloaded, parsed and started. Preloading them from index.html starts all
 * three downloads together. `as="fetch"` with `crossorigin` matches PGlite's
 * plain `fetch(url)`, so the browser reuses the preloaded response instead of
 * fetching twice. The file names are the hashed ones from this build.
 */
function preloadDatabase(): Plugin {
  return {
    name: 'tontine:preload-database',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => /^assets\/(pglite|initdb)-[\w-]+\.(wasm|data)$/.test(f));
        if (files.length !== 3) throw new Error(`expected PGlite's three files in the bundle, found: ${files.join(', ') || 'none'}`);
        // Added by a small inline script, and only when no other tab holds the ledger lock: a second tab
        // cannot open the ledger, would never use the files, and Chromium warns about every unused preload
        // (review fix apps 9).
        return [{ tag: 'script', children: preloadScript(files.sort(), { lock: DB_LOCK }), injectTo: 'head' as const }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadDatabase()],
  base: './',
  resolve: {
    alias: [
      { find: /^node:crypto$/, replacement: adapter('nodeCrypto.ts') },
      { find: /^node:url$/, replacement: adapter('nodeUrl.ts') },
    ],
  },
  // PGlite loads its WASM and data bundle by URL; pre-bundling breaks that.
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'tests/**/*.property.ts'],
    // A busy machine is slower, never red (review fix apps 7): these only stop a hung test.
    // Testing Library waits are set to 60 s in tests/setup.ts; tests/unit/timeouts.test.ts checks both.
    testTimeout: 600_000,
    hookTimeout: 300_000,
    setupFiles: ['./tests/setup.ts'],
  },
});
