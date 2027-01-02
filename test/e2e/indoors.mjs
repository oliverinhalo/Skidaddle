import assert from 'node:assert/strict';
import { SHOTS, house, inTheApp } from './kit.mjs';

/** Freeze tag in a house: the phones squeak, Bluetooth says how near, and a friend's code sets the frozen free. */
export default async function indoors() {
  const { ada, bob, cat, all, places, gather, end } = await house('indoors');
  await inTheApp(ada, { allowed: 'yes', on: true, sends: true, listens: true });
  await inTheApp(bob, { allowed: 'ask', on: true, sends: true, listens: true });
  // What each phone plays, by its first note. A squeak starts at 1100, and a quack at 1250.
  for (const page of all) await page.context().addInitScript(() => {
    window.notes = [];
    const real = AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime = function (value, at) {
      if (value > 60) window.notes.push(value);
      return real.call(this, value, at);
    };
  });
  await gather();
  await bob.press(/^Play hot and cold/);
  await bob.locator('.witness-line').waitFor({ state: 'detached' });
  await bob.press('Quack');
  await bob.getByRole('button', { name: 'Quack', pressed: true }).waitFor();

  // One phone after the other, and everybody sees whose it is.
  for (const page of all) await page.evaluate(() => void (window.notes = []));
  await ada.press('Try every phone');
  const turn = (page, name, noise) => page.locator('.players .trying', { hasText: name }).getByText(noise).waitFor();
  await Promise.all([turn(ada, 'Ada', 'Squeak!'), turn(cat, 'Ada', 'Squeak!')]);
  await Promise.all([turn(ada, 'Bob', 'Quack!'), turn(bob, 'Bob', 'Quack!')]);
  await ada.screenshot({ path: `${SHOTS}/indoors-try.png` });
  await turn(ada, 'Cat', 'Squeak!');
  await ada.getByText('Did you hear them all?').waitFor();
  const played = (page) => page.evaluate(() => [1100, 1250].map((n) => window.notes.includes(n)));
  assert.deepEqual(await Promise.all(all.map(played)), [[true, false], [false, true], [true, false]]);

  // What they agreed on, for everyone to read.
  await ada.getByText('Agree on which rooms are in').waitFor();
  await ada.press('Write house rules');
  await ada.getByLabel('Everyone can read this').fill('Not in the kitchen, and no locked doors.');
  await ada.waitForTimeout(500);
  await ada.screenshot({ path: `${SHOTS}/house-rules-sheet.png` });
  await ada.press('Save');
  await bob.getByText('Ada wrote down the house rules').waitFor();
  await bob.getByText('Not in the kitchen, and no locked doors.').waitFor();
  await ada.getByText('Turn your phones up.').waitFor();
  for (const page of [ada, bob]) await page.locator('p.house-rules').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await bob.waitForTimeout(300);
  await ada.screenshot({ path: `${SHOTS}/house-rules-ada.png` });
  await bob.screenshot({ path: `${SHOTS}/house-rules-bob.png` });

  // Sardines takes three, and only one of them hides.
  await ada.getByRole('button', { name: /^Sardines/ }).click();
  await ada.getByText(/One hides and everyone else looks/).waitFor();
  assert.ok(await ada.getByRole('button', { name: 'Start the game' }).isEnabled());
  await ada.getByRole('button', { name: /^Freeze tag/ }).click();
  await bob.getByRole('heading', { name: 'Freeze tag' }).waitFor();
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 2; i++) await ada.press('Less: Time to hide');
  for (let i = 0; i < 4; i++) await ada.press('Less: Phones squeak every');
  await ada.press('More: Phones squeak every');
  await ada.screenshot({ path: `${SHOTS}/indoors-lobby.png` });
  await ada.press('Start the game');
  await bob.locator('.reveal').getByText('until a friend sets you free').waitFor();
  for (const page of all) await page.locator('.reveal').waitFor({ state: 'detached' });
  await ada.getByText('2 free').waitFor();

  // A hider's screen is dark at any time of day, and makes no sound but its squeak.
  const bright = (page) => page.evaluate(() => getComputedStyle(document.querySelector('.inside')).backgroundColor);
  assert.equal(await bright(bob), 'rgb(14, 14, 14)');
  assert.equal(await bright(ada), 'rgb(255, 255, 255)');
  await bob.getByText('Your phone quacks in').waitFor();
  await ada.locator('.groups').getByText('Bobquack').waitFor();
  for (const page of [ada, bob, cat]) await page.evaluate(() => void (window.notes = []));
  // Cat keeps quiet this once.
  await cat.press(/^Hush/);
  await cat.getByText('Quiet in').waitFor();
  await Promise.all([bob.getByText('Quack!').waitFor({ timeout: 30_000 }), ada.getByText('Listen!').waitFor({ timeout: 30_000 }), ada.getByText('One phone kept quiet').waitFor({ timeout: 30_000 }), cat.getByText('Shh!').waitFor({ timeout: 30_000 })]);
  const squeaked = (page) => page.evaluate(() => window.notes.filter((n) => n === 1100 || n === 1250).length);
  await bob.waitForFunction(() => window.notes.includes(1250));
  await bob.screenshot({ path: `${SHOTS}/indoors-squeak.png` });
  assert.deepEqual(await bob.evaluate(() => [...new Set(window.notes)].filter((n) => n !== 1250 && n !== 640)), [], 'a phone in a hiding place made another sound');
  assert.equal(await squeaked(ada), 0, 'the hunter squeaked');
  assert.equal(await squeaked(cat), 0, 'a phone that was hushed squeaked');

  // Bluetooth says how near, to both of them.
  const { beacon } = await ada.evaluate(() => window.radio.be);
  const near = (dbm) => bob.evaluate(([beacon, dbm]) => window.radio.hear([[beacon, dbm]]), [beacon, dbm]);
  await ada.locator('.warmth').getByText('Cold').waitFor();
  await near(-75);
  await ada.locator('.warmth').getByText('Warm').waitFor();
  await near(-50);
  await ada.locator('.warmth').getByText('Hot').waitFor();
  await bob.locator('.warmth').getByText('Right here').waitFor();
  await ada.screenshot({ path: `${SHOTS}/indoors-hot.png` });

  const type = async (page, tag) => {
    for (const digit of tag) await page.locator('.keypad').getByRole('button', { name: digit, exact: true }).click();
  };
  await bob.press('Caught?');
  const tag = await bob.locator('.tag-sheet .tag-code').textContent();
  const shade = (what) => bob.evaluate((what) => getComputedStyle(document.querySelector(what)).backgroundColor, what);
  assert.equal(await shade('.tag-sheet .sheet-body'), 'rgb(27, 27, 27)', 'a sheet lights up a hiding place');
  await ada.press('Freeze someone');
  await ada.press('Their code');
  await type(ada, tag);
  await bob.getByRole('heading', { name: 'Freeze!' }).waitFor();
  await ada.getByText('1 free, 1 frozen').waitFor();
  const ice = await bob.locator('.inside .tag-code').textContent();
  assert.notEqual(ice, tag, 'the hunter knows the code that sets them free');
  // What is seen of the sheet as it goes is as dark as it was.
  await bob.locator('.tag-sheet').waitFor({ state: 'detached' });
  assert.equal(await shade('body'), 'rgb(14, 14, 14)');
  await bob.screenshot({ path: `${SHOTS}/indoors-frozen.png` });
  await cat.press(/^Free Bob/);
  await type(cat, ice);
  await bob.getByText('Nobody can catch you').waitFor();
  await bob.getByText('Your phone quacks in').or(bob.getByText('Quack!')).first().waitFor();

  await end();
  await ada.getByRole('heading', { name: 'Runners win' }).waitFor();
  await ada.getByText('Cat set Bob free').waitFor();
  assert.equal(await ada.locator('.lasted li').count(), 2);
  await ada.screenshot({ path: `${SHOTS}/indoors-results.png` });
  await cat.getByRole('heading', { name: 'Runners win' }).waitFor();
  await bob.waitForFunction(() => document.documentElement.dataset.theme === 'day');
  assert.deepEqual(places, [], 'somebody was asked where they are');
}
