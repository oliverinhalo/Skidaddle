// Redraws public/preview.png, the picture chat apps show beside a link.
// Run with the site running: node scripts/preview.mjs http://localhost:5173
import { chromium } from 'playwright';
import sharp from 'sharp';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.goto(process.argv[2] ?? 'http://localhost:5173');
await page.addStyleTag({ content: `
  .home-links, .home-main, .home-scene, .home-foot > .menu-row, .home-phone { display: none !important; }
  .home { display: block !important; }
  .home-head, .home-foot, .reel { position: absolute !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; }
  .home-head { left: 64px; top: 176px; }
  .wordmark { font-size: 76px !important; }
  .home-foot { display: block !important; left: 64px; top: 284px; width: 520px !important; }
  .headline { font-size: 62px !important; }
  .reel { left: 590px; right: 0; top: 0; bottom: 0; padding: 26px 0 !important; mask-image: linear-gradient(90deg, transparent 92px, #000 100px) !important; }
` });
// The same moment every time: three seconds into the chase.
await page.locator('.reel-now', { hasText: '4:09' }).waitFor();
const shot = await page.screenshot();
await sharp(shot).png({ palette: true, quality: 90 }).toFile('public/preview.png');
await browser.close();
