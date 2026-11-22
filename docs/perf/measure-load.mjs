// Cold-load timing for both apps on their production builds.
//
//   pnpm --filter the-tontine build && pnpm --filter haunted-tip-jar build
//   node docs/perf/measure-load.mjs [runs=3] [browser=chromium] [mbps]
//
// For each app it starts `vite preview` on a spare port, then opens the page
// `runs` times, each in a fresh browser context (empty HTTP cache, empty
// IndexedDB, so PGlite downloads, initialises and seeds from scratch). The
// time is `performance.now()` in the page (milliseconds since navigation
// start) at the first animation frame where the first meaningful content is
// visible: the seeded circle's heading in The Tontine, the jar's heading and
// goal in the Tip Jar. Boot stages, when the app records them as
// `performance.mark('boot:<stage>')`, are printed too.
//
// With `mbps` (Chromium only), the network is throttled through the DevTools
// protocol to that download speed with 40 ms latency (MEASURE_LATENCY overrides it). vite preview does not
// compress, so every byte of the 15.6 MB of PGlite files crosses the link;
// Vercel sends about 5.4 MB with brotli. Use it to compare builds, not to
// predict the live site.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(new URL('../../apps/the-tontine/package.json', import.meta.url));
const pw = require('@playwright/test');

const runs = Number(process.argv[2] ?? 3);
const browserName = process.argv[3] ?? 'chromium';
const mbps = process.argv[4] ? Number(process.argv[4]) : null;
const overallMs = Number(process.env.MEASURE_TIMEOUT_MS ?? 300_000);

const apps = [
  {
    name: 'the-tontine',
    port: 4180,
    // The seeded circle's heading, rendered from the ledger.
    ready: () => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'The Midnight Circle' && h.getBoundingClientRect().height > 0),
  },
  {
    name: 'haunted-tip-jar',
    port: 4181,
    // The jar's heading and its goal, read from the ledger.
    ready: () => {
      const h = [...document.querySelectorAll('h1')].some((e) => e.textContent === 'Spooky Streams');
      const goal = document.querySelector('[data-testid="goal-text"]');
      return h && goal !== null && goal.getBoundingClientRect().height > 0;
    },
  },
];

function serve(app) {
  const child = spawn(`${root}apps/${app.name}/node_modules/.bin/vite`, ['preview', '--port', String(app.port), '--strictPort'], {
    // MEASURE_SUBDIR serves another build of the same app, for example HEAD's sources built in apps/<app>/.baseline.
    cwd: `${root}apps/${app.name}${process.env.MEASURE_SUBDIR ? `/${process.env.MEASURE_SUBDIR}` : ''}`,
    stdio: ['ignore', 'pipe', 'pipe'],
    // Its own process group, so stopping it cannot signal this script.
    detached: true,
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${app.name}: preview did not start`)), 30_000);
    child.stdout.on('data', (d) => {
      if (String(d).includes(`${app.port}`)) {
        clearTimeout(t);
        resolve(child);
      }
    });
    child.on('exit', (code) => reject(new Error(`${app.name}: preview exited ${code}`)));
  }).then((c) => ({ stop: () => process.kill(-c.pid, 'SIGTERM') }));
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// Overall timeout (MEASURE_TIMEOUT_MS, default 5 minutes): stops every preview,
// closes the browser and exits non-zero instead of hanging.
const servers = new Set();
let browser;
const overall = setTimeout(async () => {
  console.error(`measure-load: gave up after ${overallMs} ms`);
  for (const s of servers) s.stop();
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 5_000))]);
  process.exit(2);
}, overallMs);
browser = await pw[browserName].launch();
const results = {};
try {
  for (const app of apps) {
    const server = await serve(app);
    servers.add(server);
    try {
      const times = [];
      for (let i = 0; i < runs; i++) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        if (mbps !== null) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          const bytesPerSecond = (mbps * 1_000_000) / 8;
          await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: Number(process.env.MEASURE_LATENCY ?? 40), downloadThroughput: bytesPerSecond, uploadThroughput: bytesPerSecond });
        }
        const dbRequests = [];
        page.on('request', (r) => {
          if (/\/(pglite|initdb)-[\w-]+\.(wasm|data)$/.test(r.url())) dbRequests.push(r.url().split('/').pop());
        });
        await page.goto(`http://localhost:${app.port}/`, { waitUntil: 'commit' });
        const handle = await page.waitForFunction(`(${app.ready.toString()})() && performance.now()`, null, { polling: 'raf', timeout: 120_000 });
        const ms = Math.round(await handle.jsonValue());
        const marks = await page.evaluate(() =>
          performance
            .getEntriesByType('mark')
            .filter((m) => m.name.startsWith('boot:'))
            .map((m) => `${m.name.slice(5)}@${Math.round(m.startTime)}`),
        );
        times.push(ms);
        console.log(`${app.name} run ${i + 1}: ${ms} ms${marks.length ? `  [${marks.join(' ')}]` : ''}  requests: ${dbRequests.length} (${[...new Set(dbRequests)].length} distinct)`);
        await context.close();
      }
      results[app.name] = { runs: times, median: median(times) };
      console.log(`${app.name} median: ${median(times)} ms`);
    } finally {
      server.stop();
      servers.delete(server);
    }
  }
} finally {
  for (const s of servers) s.stop();
  await browser.close();
  clearTimeout(overall);
}
console.log(JSON.stringify({ browser: browserName, mbps, ...results }));
