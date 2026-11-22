import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const shim = (name: string) => fileURLToPath(new URL(`./src/shims/${name}`, import.meta.url));

/*
 * PGlite only asks for its wasm and data files once its own code has been
 * downloaded, parsed and started. Preloading them from index.html starts the
 * downloads together with the app's code. `as="fetch"` with `crossorigin`
 * matches PGlite's plain `fetch(url)`, so the preloaded response is reused.
 * A small inline script adds the links, so the OBS overlay (`#/overlay`),
 * which never opens a database, does not download 15 MB it will not use.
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
        const script = `if (!/^#\\/?overlay/.test(location.hash)) for (const f of ${JSON.stringify(files)}) { const l = document.createElement('link'); l.rel = 'preload'; l.as = 'fetch'; l.crossOrigin = 'anonymous'; l.href = './' + f; document.head.appendChild(l); }`;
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
