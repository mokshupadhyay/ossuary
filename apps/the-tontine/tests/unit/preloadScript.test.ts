// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { preloadScript } from '../../preloadScript';
import { DB_LOCK } from '../../vite.config';
import { LOCK_NAME } from '../../src/runtime/runtime';

/* Review finding apps 9: preload PGlite's files only in a tab that will open the database. */
const FILES = ['assets/initdb-a.wasm', 'assets/pglite-b.data', 'assets/pglite-c.wasm'];
const links = () => [...document.head.querySelectorAll('link[rel="preload"]')].map((l) => l.getAttribute('href'));

async function run(script: string, held: string[] | null, hash = '') {
  window.location.hash = hash;
  const locks = held === null ? undefined : { query: async () => ({ held: held.map((name) => ({ name })), pending: [] }) };
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  new Function(script)();
  await new Promise((r) => setTimeout(r, 0));
  return links();
}

afterEach(() => {
  document.head.innerHTML = '';
  window.location.hash = '';
});

describe('preload script', () => {
  const script = preloadScript(FILES, { lock: DB_LOCK, skipHash: '^#\\/?(?:overlay|poltergeist)' });

  it('uses the lock the app takes', () => {
    expect(DB_LOCK).toBe(LOCK_NAME);
  });

  it('preloads the three files when no other tab holds the database', async () => {
    expect(await run(script, [])).toEqual(FILES.map((f) => `./${f}`));
  });

  it('preloads nothing in a second tab, while another tab holds the lock', async () => {
    expect(await run(script, [DB_LOCK])).toEqual([]);
  });

  it('preloads as before without the Web Locks API', async () => {
    expect(await run(script, null)).toHaveLength(3);
  });

  it('skips the routes that open no database at load', async () => {
    expect(await run(script, [], '#/overlay')).toEqual([]);
    expect(await run(script, [], '#/poltergeist')).toEqual([]);
    expect(await run(script, [], '#/coffin')).toHaveLength(3);
  });
});
