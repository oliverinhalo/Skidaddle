import assert from 'node:assert/strict';
import { SHOTS, SITE, metres, phone } from './kit.mjs';

/** A game for another day: everybody says they will come, closes it, and finds it again. */
export default async function plans() {
  const ada = await phone('plans-ada');
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);

  await ada.press('Later');
  await ada.press('Save');
  await ada.getByText('Pick a day and a time.').waitFor();
  await ada.getByLabel('Another day or time').fill('2020-01-01T10:00');
  await ada.press('Save');
  await ada.getByText('That time has passed.').waitFor();
  const ideas = ada.getByRole('group', { name: 'Ideas' }).getByRole('button');
  assert.equal(await ideas.count(), 3);
  await ada.screenshot({ path: `${SHOTS}/plan-sheet.png` });
  // The last is never today.
  await ideas.nth(2).tap();
  assert.equal(await ideas.nth(2).getAttribute('aria-pressed'), 'true');
  const time = (await ideas.nth(2).locator('small').textContent()).trim();
  await ada.press('Save');
  const title = ada.locator('.plan h2');
  await title.getByText(`at ${time}`).waitFor();
  const day = await title.textContent();

  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();
  assert.equal(await ada.locator('.start-bar').count(), 0, 'a game for another day can be started by accident');
  await ada.screenshot({ path: `${SHOTS}/plan-host.png` });

  // Somebody at home, far from there and with no need to share where.
  const bob = await phone('plans-bob', { at: metres(9000, 0), colorScheme: 'dark' });
  await bob.goto(`${SITE}/${code}`);
  await bob.getByText(`${day}. One player is in so far.`).waitFor();
  await bob.screenshot({ path: `${SHOTS}/plan-door.png` });
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.plan h2').getByText(day).waitFor();
  assert.equal(await bob.getByText('Turn on your location').count(), 0, 'location is asked for days ahead');
  const toCalendar = bob.getByRole('link', { name: 'Add to calendar' });
  const [saved] = await Promise.all([bob.waitForEvent('download'), toCalendar.tap()]);
  assert.equal(saved.suggestedFilename(), `skidaddle-${code}.ics`);
  await title.waitFor();
  const file = await fetch(await toCalendar.evaluate((a) => a.href));
  assert.match(file.headers.get('content-type'), /^text\/calendar/);
  assert.match(await file.text(), /SUMMARY:Skidaddle with Ada\r\n/);
  assert.match(await bob.getByRole('link', { name: 'Directions' }).getAttribute('href'), /destination=51\.50\d+,-0\.16\d+$/);
  await bob.screenshot({ path: `${SHOTS}/plan-guest.png` });

  // Both go, and find it on the first screen.
  for (const page of [bob, ada]) {
    await page.press('Leave game');
    await page.press('Close it for now');
    await page.locator('.planned').getByText(day).waitFor();
    await page.locator('.planned').getByText(`Ada’s game, ${code}`).waitFor();
  }
  await bob.screenshot({ path: `${SHOTS}/plan-home.png` });
  await bob.reload();
  await bob.locator('.planned').tap();
  await bob.locator('.plan h2').waitFor();
  await ada.locator('.planned').tap();

  // It is still hers, and she changes her mind.
  await ada.press('Change the time');
  await ada.press('Play now instead');
  await bob.getByText('Ada can start at any time now').waitFor();
  await bob.getByText('Waiting for Ada to start.').waitFor();
  await ada.press('Start the game');
  await bob.locator('.lobby').waitFor({ state: 'detached' });
}
