import assert from 'node:assert/strict';
import { SITE, phone, retell } from './kit.mjs';

/** One phone against bots, until the first supply drop has landed. */
export default async function practice() {
  const solo = await phone('solo', { colorScheme: 'dark' });
  await retell(solo);
  await solo.goto(SITE);
  await solo.press('Play against bots');
  await solo.getByText(/^Zone set/).waitFor();
  // Going back closes whatever is on top, then goes up a page. It never drops anyone out by surprise.
  const sheet = (name) => solo.getByRole('heading', { name, exact: true });
  await solo.goBack();
  await sheet('Leave this game?').waitFor();
  await solo.goBack();
  await sheet('Leave this game?').waitFor({ state: 'detached' });
  await solo.locator('.zone-card').click();
  await solo.getByText('Use this zone').waitFor();
  await solo.goBack();
  await solo.getByText(/^Zone set/).waitFor();
  // The last circle is drawn to size, and grows with the rule.
  const wide = async () => Number((await solo.locator('.ghost-tag').textContent()).match(/\d+/)[0]);
  const before = await wide();
  await solo.getByRole('button', { name: /More rules/ }).click();
  await solo.press('More: Final size');
  await solo.waitForFunction((was) => Number(document.querySelector('.ghost-tag')?.textContent.match(/\d+/)[0]) > was, before);
  await solo.getByRole('button', { name: /plays as Random/ }).first().click();
  await solo.press('Start the game');
  await solo.locator('.side-chip.side-hunter').waitFor();
  assert.equal(await solo.locator('.ghost-tag').count(), 0, 'the preview stays out of the game');
  await solo.goBack();
  await sheet('Menu').waitFor();
  await solo.goBack();
  await sheet('Menu').waitFor({ state: 'detached' });
  const hint = solo.getByText('Tap the map to walk there.');
  await hint.waitFor();
  await solo.press('Compass');
  await hint.waitFor({ state: 'detached' });
  await solo.press('Back to the map');
  await hint.waitFor();
  await solo.locator('.targets li').first().waitFor({ timeout: 50_000 });
  await solo.press('Menu');
  await solo.press('End game');
  await solo.press('End it for everyone');
  await solo.getByRole('heading', { name: 'Runners win' }).waitFor();
  assert.equal(await solo.locator('.confetti').count(), 0, 'the hunter lost, and gets a cheer');
  // The replay's map closes in with the zone, and draws back for somebody who is further out.
  await solo.press('Pause replay');
  // Space does the same from anywhere on the page.
  await solo.evaluate(() => document.activeElement.blur());
  await solo.keyboard.press('Space');
  await solo.getByRole('button', { name: 'Pause replay' }).waitFor();
  await solo.keyboard.press('Space');
  await solo.getByRole('button', { name: 'Play replay' }).waitFor();
  const replay = solo.getByLabel('Replay position');
  const apart = (a, b) => solo.evaluate((two) => {
    const [p, q] = two.map((i) => document.querySelectorAll('.pip')[i].getBoundingClientRect());
    return Math.hypot(p.x - q.x, p.y - q.y);
  }, [a, b]);
  const settles = async (at, ok, why) => {
    await replay.fill(String(at));
    let now = 0;
    for (let i = 0; i < 50 && !ok(now); i++) {
      await solo.waitForTimeout(100);
      now = await apart(0, 1);
    }
    assert.ok(ok(now), `${why}: ${now}`);
    return now;
  };
  await replay.fill('100');
  await solo.waitForTimeout(1500);
  const all = await apart(0, 1);
  await settles(500, (d) => d > all * 1.6, `it stayed as far away as at the start, ${all}`);
  await settles(800, (d) => d > 0 && d < all * 1.1, `somebody was left out of the picture, with ${all} at the start`);
  await settles(900, (d) => d > all * 1.6, 'it did not close in again');
  // Everyone is where they were at that moment, and not still on their way there.
  await replay.fill('1000');
  await solo.waitForTimeout(200);
  const gap = await apart(1, 2);
  assert.ok(gap < 3, `two players who met are ${gap} pixels apart`);
  await solo.goBack();
  await sheet('Leave this game?').waitFor();
  await solo.press('Leave game');
  await solo.getByRole('button', { name: 'Play against bots' }).waitFor();
}
