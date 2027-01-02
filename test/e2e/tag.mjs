import assert from 'node:assert/strict';
import { SHOTS, house } from './kit.mjs';

/** Tag in a house: the turn goes from hand to hand, and by itself when nobody is tagged for a minute. Then out again, to the map. */
export default async function tag() {
  const { ada, bob, cat, all, places, gather, end } = await house('tag');
  // Bob has had the sound off since some other game.
  await bob.context().addInitScript(() => localStorage.getItem('skiddadle.sound') ?? localStorage.setItem('skiddadle.sound', 'false'));
  await gather();
  await ada.getByText('Nobody would hear Bob’s phone. Its sound is off.').waitFor();
  await ada.locator('.players li', { hasText: 'Bob' }).getByText('Sound off').waitFor();
  await bob.press('Turn it on');
  await ada.getByText('Nobody would hear').waitFor({ state: 'detached' });
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Tag/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 2; i++) await ada.press('Less: Head start');
  for (let i = 0; i < 4; i++) await ada.press('Less: Sides change if nobody is caught for');
  await bob.getByText('If nobody is tagged for 1 min, somebody else is it.').waitFor();
  await ada.press('Start the game');
  await ada.locator('.side-chip', { hasText: 'It' }).waitFor();
  for (const page of all) await page.locator('.reveal').waitFor({ state: 'detached' });
  await ada.press('Tag someone');
  await ada.getByRole('dialog').getByRole('button', { name: /^Bob/ }).click();
  await bob.getByRole('heading', { name: 'Did Ada tag you?' }).waitFor();
  await bob.hold('Hold for yes');
  await bob.locator('.side-chip', { hasText: 'It' }).waitFor();
  await ada.locator('.side-chip', { hasText: 'Runner' }).waitFor();
  await cat.getByText('Ada tagged Bob').waitFor();
  await ada.screenshot({ path: `${SHOTS}/tag.png` });
  await bob.locator('.last-seconds').waitFor({ timeout: 75_000 });
  await bob.locator('.side-chip', { hasText: 'Runner' }).waitFor({ timeout: 20_000 });
  await bob.getByText('Nobody can catch you').waitFor();
  await end();
  await ada.locator('.verdict').getByText('The least time as it').waitFor();
  await ada.getByText(/^Nobody was tagged, so Bob and (Ada|Cat) swapped$/).or(ada.getByText(/^Nobody was caught, so /)).first().waitFor();

  // It is kept on the phone, without a zone or a distance.
  await bob.press('Leave');
  await bob.press(/^Past games/);
  await bob.locator('.past-list button').first().click();
  await bob.locator('.past-sheet').getByText('What happened').waitFor();
  assert.equal(await bob.locator('.past-sheet').getByText('You went').count(), 0);
  await bob.screenshot({ path: `${SHOTS}/tag-past.png` });

  // And out again, where there is a map.
  await ada.press('Play again');
  await ada.press('Outdoors');
  await ada.locator('.map canvas').waitFor();
  await cat.locator('.map canvas').waitFor();
  assert.deepEqual(places, [], 'somebody was asked where they are');
}
