import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { preloadScript } from './preloadScript';

/** Must equal LOCK_NAME in src/boot.ts (checked by tests/unit/preloadScript.test.ts). */
export const DB_LOCK = 'haunted-tip-jar-db';

const shim = (name: string) => fileURLToPath(new URL(`./src/shims/${name}`, import.meta.url));

/*
 * PGlite only asks for its wasm and data files once its own code has been
 * downloaded, parsed and started. Preloading them from index.html starts the
 * downloads together with the app's code. `as="fetch"` with `crossorigin`
 * matches PGlite's plain `fetch(url)`, so the preloaded response is reused.
 * A small inline script adds the links, and only in a tab that will open the
 * jar's database: not on the OBS overlay (`#/overlay`) or the poltergeist
 * page (`#/poltergeist`), which do not open it at load, and not in a second
 * tab while another tab holds the database lock (`LOCK_NAME` in src/boot.ts).
 * Those tabs would never use the files, and Chromium warns about every unused
 * preload (review fix apps 9).
 */
function preloadDatabase(): Plugin {
  return {
    name: 'tipjar:preload-database',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {})
          .filter((f) => /^assets\/(pglite|initdb)-[\w-]+\.(wasm|data)$/.test(f))
          .sort();
        if (files.length !== 3) throw new Error(`expected PGlite's three files in the bundle, found: ${files.join(', ') || 'none'}`);
        const script = preloadScript(files, { lock: DB_LOCK, skipHash: '^#\\/?(?:overlay|poltergeist)' });
        return [{ tag: 'script', children: script, injectTo: 'head' as const }];
      },
    },
  };
}

// Browser build: core's Node built-ins are replaced by the app's shims (design D2).
// Vitest uses vitest.config.ts, which has no aliases, so tests run on real Node modules.
export default defineConfig({
  base: './',
  plugins: [react(), preloadDatabase()],
  resolve: {
    alias: [
      { find: /^node:crypto$/, replacement: shim('node-crypto.ts') },
      { find: /^node:(url|fs)$/, replacement: shim('node-stubs.ts') },
    ],
  },
  optimizeDeps: {
    exclude: ['@electric-sql/pglite'],
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
  worker: { format: 'es' },
});
