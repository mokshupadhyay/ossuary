// WCAG contrast of the "Summon the Poltergeist" button in both apps, from the
// colours the production build actually computes (not from reading the CSS).
//
//   pnpm --filter the-tontine build && pnpm --filter haunted-tip-jar build
//   timeout 240 node docs/perf/check-contrast.mjs
//
// For each app and width (1280 and 390 px) it starts `vite preview`, opens the
// page in Chromium and reads, with getComputedStyle:
//   - text: the button's `color` on its `background-color` (AA: 4.5:1; the
//     label is 18.4 px bold or larger, so 3:1 would do, but we ask for 4.5);
//   - edge: the button's background on what is behind it (WCAG 1.4.11, 3:1);
//   - focus: the focus ring (`outline-color` after keyboard focus) on what is
//     behind it (3:1).
// "What is behind it" is the ancestors' backgrounds composited bottom-up,
// alpha included. A gradient counts as each of its colour stops and the worst
// result is reported. Exits 1 if any ratio is under its threshold.
// Has its own overall timeout and always stops the servers and the browser.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(new URL('../../apps/the-tontine/package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const OVERALL_MS = Number(process.env.CONTRAST_TIMEOUT_MS ?? 180_000);
const apps = [
  { name: 'the-tontine', port: 4182, path: '/', wait: 'The Midnight Circle' },
  { name: 'haunted-tip-jar', port: 4183, path: '/#/poltergeist', wait: null },
];

const servers = new Set();
let browser;
const overall = setTimeout(async () => {
  console.error(`check-contrast: gave up after ${OVERALL_MS} ms`);
  for (const s of servers) s.stop();
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 5_000))]);
  process.exit(2);
}, OVERALL_MS);

function serve(app) {
  const child = spawn(`${root}apps/${app.name}/node_modules/.bin/vite`, ['preview', '--port', String(app.port), '--strictPort'], {
    cwd: `${root}apps/${app.name}`,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const stop = () => {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {}
  };
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${app.name}: preview did not start`)), 30_000);
    child.stdout.on('data', (d) => {
      if (String(d).includes(`${app.port}`)) {
        clearTimeout(t);
        resolve({ stop });
      }
    });
    child.on('exit', (code) => reject(new Error(`${app.name}: preview exited ${code}`)));
  });
}

// Runs in the page: the button's colours and the composited backdrop candidates.
function readColours() {
  const parse = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean);
    return [Number(r), Number(g), Number(b), Number(a)];
  };
  const stops = (img) => (img && img !== 'none' ? [...img.matchAll(/rgba?\([^)]+\)/g)].map((m) => parse(m[0])) : []);
  const over = (top, bottom) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1);
  };
  const button = document.querySelector('[data-testid="summon-button"]');
  const chain = [];
  for (let el = button.parentElement; el; el = el.parentElement) chain.unshift(el);
  let backdrops = [[255, 255, 255, 1]]; // the canvas under everything
  for (const el of chain) {
    const cs = getComputedStyle(el);
    const bg = parse(cs.backgroundColor);
    if (bg && bg[3] > 0) backdrops = backdrops.map((b) => over(bg, b));
    const g = stops(cs.backgroundImage);
    if (g.length) backdrops = backdrops.flatMap((b) => g.map((s) => over(s, b)));
    // Keep the list small: only the darkest and lightest candidates matter.
    if (backdrops.length > 2) {
      const lum = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
      backdrops.sort((x, y) => lum(x) - lum(y));
      backdrops = [backdrops[0], backdrops[backdrops.length - 1]];
    }
  }
  const cs = getComputedStyle(button);
  return {
    label: button.textContent.trim(),
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    color: parse(cs.color),
    background: parse(cs.backgroundColor),
    backdrops,
    animation: cs.animationName,
  };
}

const lin = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

let failed = false;
const report = (app, width, what, value, min) => {
  const ok = value >= min;
  failed ||= !ok;
  console.log(`${app} @${width}px  ${what.padEnd(44)} ${value.toFixed(2)}:1  (needs ${min}:1) ${ok ? 'PASS' : 'FAIL'}`);
};

try {
  browser = await chromium.launch();
  for (const app of apps) {
    const server = await serve(app);
    servers.add(server);
    try {
      for (const width of [1280, 390]) {
        for (const reducedMotion of ['no-preference', 'reduce']) {
          const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion });
          try {
            const page = await context.newPage();
            await page.goto(`http://localhost:${app.port}${app.path}`);
            if (app.wait) await page.getByRole('heading', { name: app.wait }).waitFor({ timeout: 60_000 });
            const button = page.getByTestId('summon-button');
            await button.waitFor({ timeout: 60_000 });
            await button.scrollIntoViewIfNeeded();
            const c = await page.evaluate(readColours);
            if (reducedMotion === 'reduce') {
              const still = c.animation === 'none';
              failed ||= !still;
              console.log(`${app.name} @${width}px  reduced motion: glow animation ${still ? 'stopped PASS' : `still "${c.animation}" FAIL`}`);
              continue;
            }
            console.log(`${app.name} @${width}px  "${c.label}" ${c.fontSize} weight ${c.fontWeight}; text ${hex(c.color)} on ${hex(c.background)}; backdrop ${c.backdrops.map(hex).join(' / ')}`);
            report(app.name, width, 'label text on button', ratio(c.color, c.background), 4.5);
            report(app.name, width, 'button edge on backdrop (worst stop)', Math.min(...c.backdrops.map((b) => ratio(c.background, b))), 3);
            // Keyboard focus: Tab until the button has it, then read the ring.
            for (let i = 0; i < 60 && !(await button.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
            const ring = await button.evaluate((b) => ({ focused: b.matches(':focus-visible'), style: getComputedStyle(b).outlineStyle, width: getComputedStyle(b).outlineWidth, color: getComputedStyle(b).outlineColor }));
            const ringColour = ring.color.match(/\d+(\.\d+)?/g).map(Number);
            const visible = ring.focused && ring.style !== 'none' && parseFloat(ring.width) >= 2;
            failed ||= !visible;
            console.log(`${app.name} @${width}px  focus ring: ${ring.style} ${ring.width} ${hex(ringColour)} ${visible ? 'visible' : 'NOT VISIBLE FAIL'}`);
            report(app.name, width, 'focus ring on backdrop (worst stop)', Math.min(...c.backdrops.map((b) => ratio(ringColour, b))), 3);
          } finally {
            await context.close();
          }
        }
      }
    } finally {
      server.stop();
      servers.delete(server);
    }
  }
} finally {
  for (const s of servers) s.stop();
  await browser?.close();
  clearTimeout(overall);
}
process.exit(failed ? 1 : 0);
