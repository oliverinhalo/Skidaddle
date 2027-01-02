import assert from 'node:assert/strict';
import { darkBetween } from '../../src/client/sun.ts';
import { SHOTS, SITE, phone } from './kit.mjs';

/** A new screen starts at its heading, for a keyboard and a screen reader. */
const arrived = (page, title) => page.waitForFunction((title) => document.activeElement.matches('h1') && document.activeElement.textContent === title, title);

/** The smallest phone we support, and a laptop: nothing may spill sideways. */
export default async function layouts() {
  for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 800 }]) {
    const page = await phone(`layout-${viewport.width}`, { viewport, isMobile: false, hasTouch: viewport.width < 900 });
    const fits = async (where) => {
      const spill = await page.evaluate(() => {
        const wide = [...document.querySelectorAll('button, input, h1, h2, p, output')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && !e.closest('.targets, .map, .wordmark, .reel') && (r.left < -1 || r.right > innerWidth + 1);
        });
        return wide.map((e) => e.className || e.textContent);
      });
      assert.deepEqual(spill, [], `${where} spills at ${viewport.width}px`);
      // The next card on the first screen is meant to look in from the side. That may not make the page any wider.
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways at ${viewport.width}px`);
    };
    await page.goto(SITE);
    assert.equal(await page.getByRole('button', { name: /^Past games/ }).count(), 0, 'someone new was shown past games');
    await page.evaluate(() => localStorage.setItem('skiddadle.record', JSON.stringify({ games: 104, catches: 212, total: 418_000 })));
    await page.reload();
    await page.getByRole('button', { name: 'Past games 104 played, 212 caught, 418 km' }).waitFor();
    await fits('home');
    assert.ok(await page.evaluate(() => document.querySelector('.home').scrollHeight <= innerHeight), `home has to scroll at ${viewport.width}px`);
    // The card in the middle is to be seen with everyone on it, whatever the styles of other screens call their own parts.
    await page.locator('.reel-now .reel-me').waitFor();
    const seen = await page.evaluate(() => ['', ' .reel-me', ' .reel-first', ' .reel-second'].map((part) => Math.round(document.querySelector(`.reel-now${part}`).getBoundingClientRect().width)));
    assert.ok(seen[0] > 110 && seen.slice(1).every((width) => width > 6), `the first card is missing something at ${viewport.width}px: ${seen}`);
    await page.screenshot({ path: `${SHOTS}/home-${viewport.width}.png` });
    // The next card comes by itself.
    await page.locator('.reel-now .reel-side').first().waitFor();
    // Back closes what is open here too, and does not leave the site.
    await page.press('More');
    await page.press('How to play');
    await page.goBack();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(page.url(), `${SITE}/`, 'Back left the first screen');
    await page.press('Play against bots');
    await page.getByText(/^Zone set/).waitFor();
    await arrived(page, 'Practice game');
    // Somebody with only a keyboard sees what they are about to press.
    await page.getByRole('button', { name: /^Make teams/ }).focus();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const behind = await page.evaluate(() => {
        const [on, bar] = [document.activeElement, document.querySelector('.start-bar')];
        return on.closest('.lobby') && !bar.contains(on) && on.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1 ? on.textContent : '';
      });
      assert.equal(behind, '', `the bar covers what has the focus at ${viewport.width}px`);
      if (await page.evaluate(() => !!document.activeElement.closest('.start-bar'))) break;
    }
    await page.getByRole('button', { name: /More rules/ }).click();
    await fits('lobby');
    await page.locator('.zone-card').click();
    await page.getByText('Use this zone').waitFor();
    await fits('zone editor');
    await page.screenshot({ path: `${SHOTS}/editor-${viewport.width}.png` });
    await page.press('Cancel');
    // Left to chance, now and then this would be the hunter.
    await page.getByRole('button', { name: / plays as Random/ }).first().click();
    await page.getByRole('button', { name: / plays as Hunter/ }).first().click();
    await page.getByRole('button', { name: / plays as Runner/ }).first().waitFor();
    await page.press('Start the game');
    await page.locator('.side-chip.side-runner').waitFor();
    await page.locator('.reveal').waitFor({ state: 'detached' });
    await arrived(page, 'Runner');
    await fits('game');
    await page.press('Menu');
    await fits('menu');
    await page.press('Close');
    // The last ten seconds lie on the map as large as can be. They hide neither a player nor the compass.
    const onTop = (what) => page.waitForFunction((what) => {
      const [number, it] = ['.last-seconds b', what].map((one) => document.querySelector(one));
      if (!number || !it) return null;
      const { x, y, width, height } = it.getBoundingClientRect();
      number.style.cssText = 'position: fixed; inset: 0; pointer-events: auto';
      it.style.pointerEvents = 'auto';
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return top === number ? 'the number' : it.contains(top) ? 'it' : `${top?.className}`;
    }, what).then((found) => found.jsonValue());
    assert.equal(await onTop('.pip-me b'), 'it', 'the last seconds hide a player');
    await page.press('Compass');
    assert.equal(await onTop('.compass'), 'it', 'the last seconds hide the compass');
    await page.press('Back to the map');
    await page.screenshot({ path: `${SHOTS}/game-${viewport.width}.png` });
  }

  // The mouse on a button makes it stand out, and never takes away its words. Not against a bot, which can be there first.
  // They play somewhere where it gets dark in 20 minutes.
  const soon = Date.now() + 20 * 60_000;
  const lng = Array.from({ length: 720 }, (_, i) => i / 2 - 180).find((lng) => Math.abs((darkBetween(Date.now(), soon + 3_600_000, { lat: 40, lng }) ?? 0) - soon) < 2 * 60_000);
  const ada = await phone('layout-mouse', { at: { latitude: 40, longitude: lng, accuracy: 6 }, viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  const bob = await phone('layout-hunter', { at: { latitude: 40, longitude: lng + 0.0024, accuracy: 6 } });
  await bob.clock.install();
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  await bob.goto(ada.url());
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();
  // With a mouse there is a keyboard too, and the buttons say which key does the same.
  await ada.press('Draw the zone');
  await ada.press('Shape');
  const undo = ada.getByRole('button', { name: 'Undo' });
  for (const [x, y] of [[700, 300], [900, 300], [900, 500], [700, 500]]) await ada.mouse.click(x, y);
  const corners = ada.getByRole('img', { name: /^Corner \d/ });
  await corners.nth(3).waitFor();
  assert.ok(await undo.locator('kbd').isVisible(), 'nobody can know about the key');
  await ada.screenshot({ path: `${SHOTS}/keys.png` });
  await ada.keyboard.press('Control+z');
  await corners.nth(3).waitFor({ state: 'detached' });
  assert.equal(await corners.count(), 3);
  await ada.keyboard.press('Escape');
  await ada.locator('.big-code').waitFor();
  await ada.keyboard.press('Escape');
  await ada.locator('.big-code').waitFor();
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await Promise.all([ada, bob].map((p) => p.getByText(/^Dark by \d+:\d\d$/).waitFor()));
  await ada.getByRole('button', { name: /^Bob plays as Random/ }).click();
  await ada.getByRole('button', { name: /^Bob plays as Hunter/ }).waitFor();
  await bob.screenshot({ path: `${SHOTS}/lobby-dark.png` });
  // A short game is over before that.
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await Promise.all([ada, bob].map((p) => p.getByText(/^Dark by/).waitFor({ state: 'detached' })));
  // For Bob it is dark by the time they play, and that phone was never told which colours to use.
  await bob.clock.setSystemTime(soon + 10 * 60_000);
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  await ada.press('Start the game');
  await ada.locator('.side-chip.side-runner').waitFor();
  await ada.getByRole('button', { name: 'Caught?' }).click({ timeout: 45_000 });
  const button = ada.getByRole('button', { name: 'Or hold to say you are caught' });
  const looks = () => button.evaluate((it) => {
    const { backgroundColor, backgroundImage, color } = getComputedStyle(it);
    return { on: matchMedia('(hover: hover)').matches, veil: backgroundImage !== 'none', ink: `${color} on ${backgroundColor}` };
  });
  await ada.mouse.move(5, 5);
  const at = await looks();
  await button.hover();
  assert.deepEqual(await looks(), { on: true, veil: true, ink: at.ink }, 'a button under the mouse');
  const colours = (page) => page.evaluate(() => document.documentElement.dataset.theme);
  await bob.waitForFunction(() => document.documentElement.dataset.theme === 'night');
  await bob.screenshot({ path: `${SHOTS}/dark-outside.png` });
  assert.equal(await colours(ada), 'day', 'night colours in daylight');
  await bob.press('Menu');
  await bob.press('Day');
  assert.equal(await colours(bob), 'day', 'nobody can have it bright in the dark');
}
