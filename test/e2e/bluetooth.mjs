import assert from 'node:assert/strict';
import { SHOTS, SITE, inTheApp, metres, phone } from './kit.mjs';

/** Two phones in the app settle a catch by Bluetooth, although the runner does not answer. */
export default async function bluetooth() {
  const ada = await phone('bluetooth-ada', { at: metres(0, 0) });
  const bob = await phone('bluetooth-bob', { at: metres(12, 0), colorScheme: 'dark' });
  const cat = await phone('bluetooth-cat', { at: metres(-150, 0) });
  await inTheApp(ada, { allowed: 'ask', on: true, sends: true, listens: true }, { allowed: false, restricted: false });
  await inTheApp(bob, { allowed: 'yes', on: false, sends: true, listens: true }, { allowed: false, restricted: true });
  for (const page of [ada, bob]) await page.route('https://api.github.com/**', (route) => route.abort());
  await ada.goto(SITE);
  // A finger that goes back shows what is behind the sheet, and can still change its mind. On the first screen Android has it.
  const app = (key, is) => ada.waitForFunction(([key, is]) => window.back[key] === is, [key, is]);
  const lowered = () => ada.locator('dialog.sheet').evaluate((it) => Math.round(new DOMMatrix(getComputedStyle(it).transform).m42));
  await app('button', false);
  await app('finger', false);
  await ada.press('More');
  await app('finger', true);
  await ada.evaluate(() => window.back.go('start', 0));
  await ada.evaluate(() => window.back.go('progress', 0.5));
  const half = await lowered();
  assert.ok(half > 20, `the sheet does not follow the finger: ${half}`);
  await ada.screenshot({ path: `${SHOTS}/back-peek.png` });
  await ada.evaluate(() => window.back.go('cancel', 0.5));
  await ada.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('dialog.sheet')).transform).m42 === 0);
  await ada.evaluate(() => window.back.go('progress', 0.9));
  await ada.evaluate(() => window.back.go('commit', 0.9));
  await ada.locator('dialog.sheet').waitFor({ state: 'detached' });
  await app('finger', false);
  assert.equal(await ada.evaluate(() => window.back.left), 0, 'it left the app');
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  for (const [page, name] of [[bob, 'Bob'], [cat, 'Cat']]) {
    await page.goto(`${SITE}/${code}`);
    await page.getByLabel('Your name').fill(name);
    await page.press('Join game');
    await page.locator('.waiting-line').waitFor();
  }
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();

  // One question at a time: first where they are, then whether the game may go on in a pocket, and only then Bluetooth.
  const pocket = (page) => page.getByText('Keep playing with the screen off');
  assert.equal(await ada.locator('.witness-line').count(), 0, 'asked about Bluetooth before location');
  assert.equal(await pocket(ada).count(), 0, 'asked about the background before location');
  await ada.press('Turn on location');
  await pocket(ada).waitFor();
  assert.equal(await ada.locator('.witness-line').count(), 0, 'asked two things at once');
  await ada.screenshot({ path: `${SHOTS}/background-ask.png` });
  await ada.press('Allow');
  await pocket(ada).waitFor({ state: 'detached' });
  assert.equal(await ada.getByRole('button', { name: /^Background use/ }).count(), 0, 'still listed although it is allowed');
  await ada.locator('.witness-line').waitFor();
  await ada.screenshot({ path: `${SHOTS}/bluetooth-ask.png` });
  await ada.press(/^Let phones settle catches/);
  await ada.locator('.witness-line').waitFor({ state: 'detached' });
  await bob.press('Turn on location');
  await bob.getByText('Background use is turned off').waitFor();
  await bob.screenshot({ path: `${SHOTS}/background-off.png` });
  await bob.press('Not now');
  await bob.getByText('Bluetooth is off').waitFor();
  await bob.getByRole('button', { name: /^Background use Off/ }).waitFor();
  await bob.screenshot({ path: `${SHOTS}/bluetooth-off.png` });
  await bob.evaluate(() => window.radio.turn({ on: true }));
  await bob.locator('.witness-line').waitFor({ state: 'detached' });
  // A web page cannot find out how far up the volume is, so Cat is asked, and then nothing more.
  await cat.getByText('Turn your sound on').waitFor();
  await cat.press('Not now');
  await cat.locator('.location-card').waitFor({ state: 'detached' });
  assert.equal(await cat.locator('.witness-line').count(), 0, 'the website was asked for something it cannot do');

  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  await ada.press('Start the game');
  await ada.locator('.side-chip.side-hunter').waitFor();
  await ada.waitForFunction(() => window.radio.be?.beacon);
  await bob.waitForFunction(() => window.radio.be?.listen.length);
  const sent = await ada.evaluate(() => window.radio.be);
  const listens = await bob.evaluate(() => window.radio.be);
  assert.deepEqual(sent, { beacon: listens.listen[0], listen: [], hard: false });
  assert.deepEqual(listens, { beacon: null, listen: [sent.beacon], hard: false }, 'a runner can be found by Bluetooth');

  await bob.locator('.reveal').waitFor({ state: 'detached' });
  await ada.locator('.reveal').waitFor({ state: 'detached' });
  // Thought again, in the middle of the game.
  await bob.press('Menu');
  await bob.press(/^Background use/);
  await bob.getByRole('button', { name: /^Background use/ }).waitFor({ state: 'detached' });
  await bob.press('Close');
  await ada.press('Catch a runner');
  await ada.press('Bob', { exact: true });
  await bob.getByRole('heading', { name: 'Did Ada catch you?' }).waitFor();
  await bob.waitForFunction(() => window.radio.be.hard);
  // Somewhere near is no proof.
  const hear = (dbm) => bob.evaluate(([beacon, dbm]) => window.radio.hear([[beacon, dbm]]), [sent.beacon, dbm]);
  await hear(-80);
  await bob.waitForTimeout(2500);
  assert.equal(await bob.locator('.side-chip.side-runner').count(), 1, 'caught by a hunter who was only near');
  await hear(-55);
  await cat.getByText('Bob was caught by Ada').waitFor();
  await bob.waitForFunction(() => !window.radio.be.listen.length);
}
