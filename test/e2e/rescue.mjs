import assert from 'node:assert/strict';
import { SHOTS, SITE, metres, phone } from './kit.mjs';

/** Three phones: a runner is caught, and a friend sets them free with the hunter standing right there. */
export default async function rescue() {
  const ada = await phone('rescue-ada');
  const bob = await phone('rescue-bob', { at: metres(150, 0), colorScheme: 'dark' });
  const cat = await phone('rescue-cat', { at: metres(-250, 0) });
  // Everything the hunter's phone is told, whether or not it shows it.
  const told = [];
  ada.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => typeof payload === 'string' && payload !== 'pong' && told.push(JSON.parse(payload))));

  await ada.goto(SITE);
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
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  // It makes no sense where caught runners change sides, so each of the two turns the other off.
  const free = ada.getByRole('button', { name: /^Rescue/ }), join = ada.getByRole('switch', { name: /^Caught runners become hunters/ });
  const both = async () => [await free.getAttribute('aria-pressed') === 'true', await join.isChecked()];
  assert.deepEqual(await both(), [false, true]);
  await free.click();
  assert.deepEqual(await both(), [true, false]);
  await free.click();
  assert.deepEqual(await both(), [false, true]);
  await free.click();
  await join.click();
  assert.deepEqual(await both(), [false, true]);
  await free.click();
  await bob.getByText(/^Caught runners wait where they are/).waitFor();
  await ada.press('Start the game');
  await bob.locator('.reveal').waitFor();
  await bob.locator('.reveal').waitFor({ state: 'detached' });
  await bob.press('Menu');
  await bob.press('Voice off');
  await bob.press('Close');

  const showTag = async () => {
    await bob.press('Caught?');
    return bob.locator('.tag-code').textContent();
  };
  const enter = async (tag) => {
    // Tapped while the sheet slides up. By the time the finger lifts, somebody's name is under it.
    const sliding = await ada.addStyleTag({ content: '.sheet[open] { animation-play-state: paused; animation-delay: -0.05s; }' });
    await ada.press('Catch a runner');
    const { x, y } = await ada.getByRole('button', { name: 'Their code' }).boundingBox();
    const finger = await ada.context().newCDPSession(ada);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 20, y: y + 20 }] });
    await sliding.evaluate((style) => void (style.textContent = style.textContent.replace('0.05s', '0.15s')));
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sliding.evaluate((style) => style.remove());
    for (const digit of tag) await ada.locator('.keypad').getByRole('button', { name: digit, exact: true }).click();
  };
  await ada.stand(150, 5);
  const tag = await showTag();
  await enter(tag);

  // Bob is told to stay put, and nothing about where Cat is.
  await bob.getByRole('heading', { name: 'Stay where you are' }).waitFor();
  await bob.getByText('Nobody is with you yet').waitFor();
  await bob.getByText('1 runner is still free.').waitFor();
  assert.equal(await bob.locator('.pip-runner').count(), 0, 'a caught runner was shown a free one');
  await bob.screenshot({ path: `${SHOTS}/caught.png` });
  // On a small phone two lines of news leave the title alone, and at twice the text the bar is there without scrolling.
  const boxes = (...what) => Promise.all(what.map((it) => bob.locator(it).evaluate((e) => e.getBoundingClientRect().toJSON())));
  await bob.setViewportSize({ width: 320, height: 568 });
  const [stay, score] = await boxes('.caught-screen h2', '.score');
  assert.ok(stay.top > score.bottom + 90, 'two lines of news would cover the title');
  await bob.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  await bob.waitForTimeout(300);
  await bob.screenshot({ path: `${SHOTS}/caught-large.png` });
  const [screen, words, bar] = await boxes('.caught-screen', '.caught-how', '.caught-bar');
  assert.ok(words.bottom < bar.bottom && bar.bottom <= screen.bottom, 'how it is going is out of sight at twice the text');
  await bob.evaluate(() => void (document.documentElement.style.fontSize = ''));
  await bob.setViewportSize({ width: 390, height: 844 });
  await bob.press('Messages');
  await bob.press('Hunter near me');
  await cat.getByText('Bob: Hunter near me').waitFor();
  assert.equal(await ada.getByText('Bob: Hunter near me').count(), 0, 'the hunter heard a caught runner');

  await cat.getByRole('button', { name: /^Set Bob free/ }).waitFor();
  await cat.locator('.pip-waiting b').waitFor();
  await ada.locator('.pip-waiting b').waitFor();
  await cat.press('Compass');
  await cat.locator('.reading').getByText('Bob').waitFor();
  await cat.press('Back to the map');

  // Cat comes to help. Only the two of them can tell.
  await bob.forget();
  await bob.evaluate(() => void (window.said = []));
  const from = told.length;
  await cat.stand(150, -6);
  await cat.getByText('Stay close').waitFor();
  await bob.locator('.caught-how').getByText(/^\d seconds? to go$/).waitFor();
  await cat.waitForTimeout(3000);
  await cat.screenshot({ path: `${SHOTS}/rescuing.png` });
  await bob.screenshot({ path: `${SHOTS}/being-freed.png` });
  assert.equal(await ada.locator('.pip-waiting').evaluate((e) => Number(e.style.getPropertyValue('--held'))), 0, 'the hunter saw a rescue under way');
  assert.deepEqual(await bob.evaluate(() => window.said), [], 'the phone beside the hunter spoke up');
  assert.equal(await bob.evaluate(() => window.buzzes.filter((b) => b === '30').length), 1, 'one short buzz and no more');

  await bob.getByRole('heading', { name: 'You are free. Go!' }).waitFor();
  const [title, hud] = await Promise.all(['.free-screen h2', '.score'].map((it) => bob.locator(it).evaluate((e) => e.getBoundingClientRect().toJSON())));
  assert.ok(title.top > hud.bottom + 80, 'two lines of news would cover the title');
  await ada.getByText('Bob was set free').waitFor();
  await cat.getByText('You set Bob free').waitFor();
  const during = told.slice(from, told.findIndex((m, i) => i >= from && JSON.stringify(m).includes('"freed"')));
  // Usually there is nothing at all, so make sure that this would have seen it.
  assert.ok(told.slice(0, from).some((m) => m.game?.waiting.length), 'nothing was recorded, so this proves nothing');
  for (const m of during) {
    assert.ok(!JSON.stringify(m).includes('freeing'), 'the hunter was told of a rescue');
    assert.ok((m.game?.waiting ?? []).every((w) => w.held === 0), 'the hunter was told how a rescue was going');
  }

  // A new code, and it does not work for a while.
  const again = await bob.locator('.free-code').textContent();
  assert.match(again, /^\d{4}$/);
  assert.notEqual(again, tag, 'the old code still works');
  await bob.screenshot({ path: `${SHOTS}/freed.png` });
  assert.equal(await bob.locator('.reveal').count(), 0, 'told they are a runner all over again');
  await enter(again);
  await ada.locator('.problem').getByText(/^Bob was only just set free\. Wait \d+ seconds?\.$/).waitFor();
  assert.equal(await ada.locator('.toast', { hasText: 'only just set free' }).count(), 0, 'the same problem was told twice');
  await ada.press('Close');
  // The map comes back by itself, because by then the hunters matter more. The code is still there.
  await bob.locator('.free-screen').waitFor({ state: 'detached', timeout: 6000 });
  await bob.locator('.free-band').getByText(again).waitFor();
  await bob.locator('.map-tools').getByRole('button', { name: 'Follow me' }).waitFor();
  await bob.locator('.free-band').waitFor({ state: 'detached', timeout: 25_000 });
  await enter(again);
  await bob.getByRole('heading', { name: 'Stay where you are' }).waitFor();
  await ada.press('Menu');
  await ada.press('End game');
  await ada.press('End it for everyone');
  await ada.getByText(/set free once/).waitFor();
  // For a phone in a pocket.
  await bob.heard(/Runners win!$/);
  await ada.getByRole('button', { name: /^First caught, .*Bob/ }).waitFor();
  await bob.screenshot({ path: `${SHOTS}/rescue-results.png` });
}
