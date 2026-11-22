// Captures the README screenshots and the storm clip from the local production builds.
// Prerequisites: `pnpm --filter the-tontine build && pnpm --filter haunted-tip-jar build`, then
// `pnpm --filter the-tontine preview` (port 4173) and `pnpm --filter haunted-tip-jar preview` (port 4174).
// Run from the repo root: `node docs/img/capture.mjs [shots|video]`. Raw files go to docs/img/raw/; delete it after use.
//
// Post-processing used for the committed images (ImageMagick 7 and ffmpeg), run in docs/img/:
//   crop the storm shots to the part with both drift meters:
//     tontine-storm-desktop 1116x960+0+0, tontine-storm-mobile 366x1000+0+0,
//     tipjar-storm-desktop 1440x1300+0+0, tipjar-storm-mobile 390x1540+0+0
//     magick raw/<in>.png -crop <WxH+0+0> +repage raw/c-<in>.png
//   then reduce every PNG to a 256-colour palette:
//     magick <in>.png -strip -dither None -colors 256 -define png:compression-level=9 PNG8:<out>.png
//   the storm clip (last ~15 s of the recording, from the click to both gauges):
//     ffmpeg -ss 3.8 -i raw/storm.webm -vf "fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" -loop 0 storm-tontine.gif
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../apps/the-tontine/package.json'));
const { chromium } = require('@playwright/test');

const TONTINE = 'http://localhost:4173';
const TIPJAR = 'http://localhost:4174';
const RAW = path.join(here, 'raw');
mkdirSync(RAW, { recursive: true });

const sizes = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'mobile', viewport: { width: 390, height: 844 } },
];
const only = process.argv[2]; // optional: 'shots' or 'video'

const browser = await chromium.launch();

async function tontine(size) {
  const context = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(TONTINE);
  await page.getByRole('heading', { name: 'The Midnight Circle', level: 2 }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(RAW, `tontine-circle-${size.name}.png`) });

  const seance = page.getByRole('region', { name: 'Summon the Poltergeist' });
  await seance.getByRole('button', { name: 'Summon the Poltergeist' }).click();
  await seance.getByTestId('seance-result').waitFor({ timeout: 180_000 });
  await page.waitForTimeout(800);
  await seance.screenshot({ path: path.join(RAW, `tontine-storm-${size.name}.png`) });
  await context.close();
}

async function tipjar(size) {
  const context = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(TIPJAR);
  await page.getByRole('heading', { name: 'Spooky Streams' }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(RAW, `tipjar-jar-${size.name}.png`) });

  await page.getByRole('link', { name: 'Summon the Poltergeist' }).click();
  await page.getByRole('button', { name: /summon the poltergeist/i }).click();
  await page.getByTestId('storm-status').filter({ hasText: 'Storm finished' }).waitFor({ timeout: 180_000 });
  await page.getByTestId('drift-ossuary').waitFor({ timeout: 90_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(RAW, `tipjar-storm-${size.name}.png`), fullPage: true });
  await context.close();
}

async function stormVideo() {
  const viewport = { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, recordVideo: { dir: RAW, size: viewport } });
  const page = await context.newPage();
  await page.goto(TONTINE);
  await page.getByRole('heading', { name: 'The Midnight Circle', level: 2 }).waitFor({ timeout: 60_000 });
  const seance = page.getByRole('region', { name: 'Summon the Poltergeist' });
  await seance.scrollIntoViewIfNeeded();
  await seance.getByRole('button', { name: 'Summon the Poltergeist' }).scrollIntoViewIfNeeded();
  const t0 = Date.now();
  await seance.getByRole('button', { name: 'Summon the Poltergeist' }).click();
  await seance.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await seance.getByTestId('seance-result').waitFor({ timeout: 180_000 });
  const tEnd = Date.now();
  await page.waitForTimeout(1000);
  // Bring both drift gauges into view.
  await seance.getByTestId('seance-result').evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  await page.waitForTimeout(3000);
  const video = page.video();
  await context.close();
  const file = await video.path();
  console.log(JSON.stringify({ video: file, clickMs: t0, resultMs: tEnd, stormSeconds: (tEnd - t0) / 1000 }));
}

if (only !== 'video') {
  for (const size of sizes) {
    await tontine(size);
    await tipjar(size);
  }
}
if (only !== 'shots') await stormVideo();
await browser.close();
