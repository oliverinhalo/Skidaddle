// Redraws public/preview.png, the picture chat apps show beside a link.
// Run with the site running: node scripts/preview.mjs http://localhost:5173
import { chromium } from 'playwright';
import sharp from 'sharp';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.goto(process.argv[2] ?? 'http://localhost:5173');
await page.addStyleTag({ content: `
  .home-links, .home-foot > :not(.headline), .home-phone { display: none !important; }
  .home-head { position: absolute !important; top: 190px; padding: 0 0 0 48px !important; }
  .wordmark { font-size: 86px !important; }
  .home-foot { margin: auto 0 186px 48px !important; padding: 0 !important; }
  .headline { margin: 0 !important; font-size: 74px !important; }
  .chase { --d: 530px !important; --x: 880px !important; --y: 315px !important; }
  .cast-two { display: none; }
` });
await page.locator('.cast-pin').waitFor();
// The same moment every time: everyone is there, and nobody blinks.
await page.evaluate(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 9_300; }));
const shot = await page.screenshot();
await sharp(shot).png({ palette: true, quality: 90 }).toFile('public/preview.png');
await browser.close();
