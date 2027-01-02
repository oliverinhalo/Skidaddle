import assert from 'node:assert/strict';
import { SITE, phone } from './kit.mjs';

/** An open page moves to a new version by itself, but never in the middle of a game. */
export default async function updates() {
  const page = await phone('updates');
  await page.clock.install();
  let opened = 0;
  page.on('request', (r) => r.isNavigationRequest() && opened++);
  await page.goto(SITE);
  await page.route('**/version.json', (route) => route.fulfill({ json: { build: 'newer' } }));

  await page.press('Play against bots');
  await page.getByText(/^Zone set/).waitFor();
  await page.press('Start the game');
  await page.locator('.side-chip').waitFor();
  const asked = page.waitForResponse('**/version.json');
  await page.clock.fastForward('06:00');
  await asked;
  await page.clock.fastForward('00:30');
  await page.waitForTimeout(1500);
  assert.equal(opened, 1, 'the page reloaded during a game');

  await page.press('Menu');
  await page.press('Leave game');
  await page.press('Yes, leave');
  await page.getByRole('button', { name: 'Start a game' }).waitFor();
  // Our service worker gives a busy server 3 seconds before it shows the page it kept.
  const moved = page.waitForEvent('load', { timeout: 10_000 });
  await page.clock.fastForward('00:30');
  await moved.catch(() => assert.fail('the page did not move to the new version'));
}
