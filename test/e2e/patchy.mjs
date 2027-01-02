import assert from 'node:assert/strict';
import { SHOTS, SITE, metres, phone, poorLine } from './kit.mjs';

/** A game in the woods: what Bob does without signal gets there, and he hears what he missed. */
export default async function patchy() {
  const line = await poorLine();
  const ada = await phone('patchy-ada', { at: metres(0, 0) });
  const bob = await phone('patchy-bob', { at: metres(90, 0) });
  const cat = await phone('patchy-cat', { at: metres(120, 40), colorScheme: 'dark' });
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  // The game is there, but the answer that says so gets lost. She finds it, and does not make another.
  const made = [];
  await ada.route('**/api/games', async (route) => {
    const answer = await route.fetch();
    made.push((await answer.json()).code);
    if (made.length < 2) return route.abort();
    return route.fulfill({ response: answer });
  });
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  assert.deepEqual(made, [code, code], 'one tap made two games');
  for (const [page, name, site] of [[bob, 'Bob', line.url], [cat, 'Cat', SITE]]) {
    await page.goto(`${site}/${code}`);
    await page.getByLabel('Your name').fill(name);
    await page.press('Join game');
    await page.locator('.waiting-line').waitFor();
  }
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  await ada.getByRole('button', { name: /^Poor signal/ }).click();
  await ada.getByRole('button', { name: /^Poor signal/, pressed: true }).scrollIntoViewIfNeeded();
  await ada.screenshot({ path: `${SHOTS}/patchy-lobby.png` });
  const less = ada.getByRole('button', { name: 'Less: Head start for runners' });
  for (let i = 0; i < 12 && await less.isEnabled(); i++) await less.click();
  await ada.press('Start the game');
  await Promise.all([ada, bob, cat].map(async (p) => {
    await p.locator('.reveal').waitFor();
    await p.locator('.reveal').waitFor({ state: 'detached' });
  }));
  const band = bob.locator('.offline');
  assert.equal(await band.count(), 0);

  // Slow, but it goes. The button says that it has not got there yet.
  line.delay = 2000;
  // The answer takes the words away again, and a busy computer may not have looked by then. So it waits for that.
  line.dead = true;
  await bob.press(/^Ghost/);
  await bob.getByRole('button', { name: 'Ghost, waiting for signal' }).waitFor();
  await band.getByText('Weak signal. Still sending 1 thing.').waitFor();
  await bob.screenshot({ path: `${SHOTS}/patchy-slow.png` });
  line.dead = false;
  await bob.getByRole('button', { name: 'Ghost ready' }).waitFor();
  await band.waitFor({ state: 'detached' });

  // Then nothing goes at all. He writes, and asks for help, and is told that nobody knows.
  line.dead = true;
  await band.waitFor({ timeout: 30_000 });
  await bob.press(/^Messages/);
  const sheet = bob.locator('.talk-sheet');
  await sheet.getByRole('textbox').fill('At the old oak');
  await sheet.getByRole('textbox').press('Enter');
  const written = Date.now();
  await sheet.locator('.waiting').getByText('Waiting for signal').waitFor();
  await bob.waitForTimeout(600);
  await bob.screenshot({ path: `${SHOTS}/patchy-written.png` });
  await sheet.getByRole('button', { name: 'Close' }).click();
  await bob.press('Menu');
  await bob.hold('Hold if you need help');
  const help = bob.getByRole('dialog').filter({ hasText: 'Nobody knows yet' });
  await help.waitFor();
  assert.match(decodeURIComponent(await help.getByRole('link', { name: 'Text where you are' }).getAttribute('href')), /^sms:\?&body=I need help\. I am here: .*51\.507\d\d,-0\.164\d\d$/);
  await bob.screenshot({ path: `${SHOTS}/patchy-help.png` });
  await help.getByRole('button', { name: 'Close' }).click();
  await band.getByText(/^No signal for \d:\d\d\. 2 things to send\.$/).waitFor();
  // Where Ada was when there was some is still worth knowing.
  await bob.getByText(/^Hunter, \d:\d\d ago$/).waitFor();
  await bob.screenshot({ path: `${SHOTS}/patchy-none.png` });
  assert.equal(await ada.locator('dialog').count(), 0);
  // However long it waited, it is news to Cat, who is told how old it is. Both at once, because it is only on the screen for a few seconds.
  await bob.waitForTimeout(Math.max(0, written + 14_000 - Date.now()));
  const arrives = Promise.all([cat.getByText(/^Bob, 0:\d\d ago: At the old oak$/).textContent({ timeout: 30_000 }), ada.getByText('Bob needs help').first().waitFor({ timeout: 30_000 })]);
  const waited = Date.now() - written;
  line.dead = false;
  line.delay = 0;
  const [news] = await arrives;
  // All of it counts, also what it then spent on its way.
  const age = Number(news.match(/0:(\d\d)/)[1]);
  assert.ok(age >= Math.floor(waited / 1000) && age <= Math.ceil((Date.now() - written) / 1000), `${age} s old, after ${waited} ms without signal`);
  await band.waitFor({ state: 'detached' });
  await bob.press('I am OK now');
  await ada.press('Carry on');
  await bob.getByText('Nearest hunter').waitFor();

  // Too little for a line, and enough for a letter now and then.
  line.onlyLetters = true;
  await band.getByText(/^Weak signal\. This is from \d+ sec ago\.$/).waitFor({ timeout: 30_000 });
  await bob.screenshot({ path: `${SHOTS}/patchy-letters.png` });
  // What happens meanwhile comes with one, and what he says goes with the next.
  await ada.stand(120, 30);
  await ada.press('Catch a runner');
  await ada.press('Their code');
  const { tag } = await cat.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    return JSON.parse(localStorage.getItem('skiddadle.last')).state.you;
  });
  for (const digit of tag) await ada.press(digit, { exact: true });
  await bob.getByText('While you had no signal, Cat was caught.').waitFor();
  await bob.screenshot({ path: `${SHOTS}/patchy-missed.png` });
  await bob.press('Menu');
  await bob.hold('Hold if you need help');
  await ada.getByText('Bob needs help').first().waitFor();
  line.onlyLetters = false;
  await band.waitFor({ state: 'detached', timeout: 30_000 });
  await bob.press('I am OK now');
  // The signal turned out to be fine, which the host can say at any time.
  await ada.press('Menu');
  const mode = ada.getByRole('switch', { name: /^Poor signal/ });
  assert.ok(await mode.isChecked());
  await mode.scrollIntoViewIfNeeded();
  await ada.screenshot({ path: `${SHOTS}/patchy-menu.png` });
  await mode.click();
  await ada.getByRole('switch', { name: /^Poor signal/, checked: false }).waitFor();
  await bob.waitForFunction(() => {
    window.dispatchEvent(new Event('pagehide'));
    return JSON.parse(localStorage.getItem('skiddadle.last')).state.game.settings.patchy === false;
  });
  await ada.press('End game');
  await ada.press('End it for everyone');
  await bob.getByRole('button', { name: /^What happened/ }).waitFor();
}
