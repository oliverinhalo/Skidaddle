import assert from 'node:assert/strict';
import { SHOTS, SITE, phone } from './kit.mjs';

/** A screen that breaks mid-game brings itself back once, then stops and offers a way in. */
export default async function recovery() {
  const page = await phone('recovery');
  await page.goto(SITE);
  await page.press('Play against bots');
  await page.getByText(/^Zone set/).waitFor();
  await page.press('Start the game');
  await page.locator('.side-chip').waitFor();
  // Every screen formats its clocks with this, so breaking it breaks the screen.
  const sabotage = () => page.evaluate(() => {
    String.prototype.padStart = () => { throw new Error('sabotage'); };
  });
  let loads = 0;
  page.on('load', () => loads++);
  await sabotage();
  await page.waitForEvent('load');
  await page.locator('.side-chip').waitFor();
  assert.equal(loads, 1);
  await sabotage();
  await page.getByRole('heading', { name: 'Something went wrong' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/recovery.png` });
  await page.press('Get back in');
  await page.locator('.side-chip').waitFor();

  // A phone in Lockdown Mode cannot draw a map. It says so, at the start and to someone who is in a game.
  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : getContext.call(this, kind, ...rest); };
  });
  await page.reload();
  await page.getByRole('heading', { name: 'No map in this browser' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Something went wrong' }).count(), 0);
  await page.press('Leave game');
  await page.locator('.home').waitFor();
  await page.getByRole('heading', { name: 'No map in this browser' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^(Start a game|Play against bots)$/ }).count(), 0, 'it starts a game that cannot be played');
  await page.screenshot({ path: `${SHOTS}/no-map.png` });
  // In a house nobody needs one.
  await page.press('Play indoors');
  const name = page.getByLabel('Your name');
  await name.or(page.getByText('Ways to play')).first().waitFor();
  if (await name.count()) {
    await name.fill('Ada');
    await page.press('Make the game');
  }
  await page.getByText('Ways to play').waitFor();
  await page.getByText('This browser has no map, so you can only play indoors.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Outdoors' }).count(), 0);
  // Somebody else can come in by the link.
  const { pathname } = new URL(page.url());
  const other = await phone('recovery-other', { permissions: [] });
  await other.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : getContext.call(this, kind, ...rest); };
  });
  await other.goto(`${SITE}${pathname}`);
  await other.getByLabel('Your name').fill('Bob');
  await other.press('Join game');
  await other.locator('.waiting-line').waitFor();
}
