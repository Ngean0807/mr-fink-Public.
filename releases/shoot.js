// Screenshots for a release, taken from the live site.
// Usage: node releases/shoot.js releases/0032
// Reads the "shots" list in <folder>/release.json. Each shot:
//   file      output name (.jpg)
//   device    "iPhone 13", "iPhone SE" or "desktop" (1280x860)
//   lang      "he" or "en"
//   hash      page to open, e.g. "#dictionary" ("" for home)
//   fill      optional [selector, text] to type before the shot
//   scrollTo  optional selector to bring under the sticky header
//   storage   optional {key: value} put in localStorage first (e.g. a watchlist to show)
//   click     optional selector to click before the shot (e.g. to open a section)
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const SITE = 'https://ngean0807.github.io/mr-fink-Public./';
const folder = process.argv[2];
const spec = JSON.parse(fs.readFileSync(path.join(folder, 'release.json'), 'utf8'));

(async () => {
  const browser = await chromium.launch();
  for (const s of spec.shots) {
    const opts = s.device === 'desktop'
      ? { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1.5 }
      : { ...devices[s.device] };
    const ctx = await browser.newContext(opts);
    await ctx.addInitScript(([l, st]) => { try { localStorage.setItem('mrfink.lang', l); for (const [k, v] of Object.entries(st || {})) localStorage.setItem(k, v); } catch (e) {} }, [s.lang, s.storage]);
    const page = await ctx.newPage();
    await page.goto(`${SITE}?v=${Date.now()}${s.hash || ''}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    if (s.click) { await page.click(s.click); await page.waitForTimeout(800); }
    if (s.fill) { await page.fill(s.fill[0], s.fill[1]); await page.waitForTimeout(600); }
    if (s.scrollTo) {
      await page.evaluate((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        window.scrollBy(0, r.top - 90);
      }, s.scrollTo);
      await page.waitForTimeout(300);
    }
    await page.screenshot({ path: path.join(folder, s.file), type: 'jpeg', quality: 78 });
    console.log('saved', path.join(folder, s.file));
    await ctx.close();
  }
  await browser.close();
})();
