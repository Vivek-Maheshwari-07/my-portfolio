// Bakes the v2 atlas plates: each House drawn from the live 3D land as an ink engraving.
// Needs the dev server running (npx vite) and puppeteer-core with a local Chrome:
//   PUPPETEER_CORE=<path to puppeteer-core> node scripts/bake-plates.mjs [http://localhost:5173]
// Writes public/v2/plates/<id>.webp, 960 x 680.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const base = process.argv[2] || 'http://localhost:5173';
const chrome = process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ids = ['govresolve', 'provenance', 'pharmsignals', 'sovereign', 'intervue', 'erp'];
const out = resolve('public/v2/plates');
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
for (const id of ids) {
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 680, deviceScaleFactor: 1 });
  await page.goto(`${base}/v2/?engrave=${id}`, { waitUntil: 'networkidle0', timeout: 90000 });
  await page.waitForFunction(() => window.__plateReady === true, { timeout: 90000 });
  await new Promise((r) => setTimeout(r, 400));
  const file = `${out}/${id}.webp`;
  await page.screenshot({ path: file, type: 'webp', quality: 80 });
  console.log('plate', file);
  await page.close();
}
await browser.close();
