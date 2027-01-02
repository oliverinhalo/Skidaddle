import assert from 'node:assert/strict';
import { SHOTS, SITE, metres, phone } from './kit.mjs';

/** Somebody who made the game and does not play it: a teacher, with their phone's location off. */
export default async function referee() {
  const rae = await phone('referee-rae', { permissions: [] });
  const ada = await phone('referee-ada');
  const bob = await phone('referee-bob', { at: metres(120, 40), colorScheme: 'dark' });
  await rae.goto(SITE);
  await rae.press('Start a game');
  await rae.getByLabel('Your name').fill('Rae');
  await rae.press('Make the game');
  await rae.locator('.big-code').waitFor();
  const code = new URL(rae.url()).pathname.slice(1);
  await rae.getByText('Turn on your location').waitFor();
  await rae.press('Add a referee');
  await rae.getByRole('switch', { name: 'Rae (you)' }).click();
  await rae.screenshot({ path: `${SHOTS}/referee-pick.png` });
  await rae.press('Done');
  // Nobody needs to know where they are.
  await rae.getByText('Turn on your location').waitFor({ state: 'detached' });
  for (const [page, name] of [[ada, 'Ada'], [bob, 'Bob']]) {
    await page.goto(`${SITE}/${code}`);
    await page.getByLabel('Your name').fill(name);
    await page.press('Join game');
    await page.locator('.waiting-line').waitFor();
    if (name === 'Bob') continue;
    await rae.press('Draw the zone');
    await rae.getByLabel('Find a place').fill('hyde park');
    await rae.press('Search', { exact: true });
    await rae.getByRole('button', { name: /^Hyde Park/ }).click();
    await rae.press('Use this zone');
    await rae.getByText('You need at least 2 players besides the referee.').waitFor();
    assert.ok(await rae.getByRole('button', { name: 'Start the game' }).isDisabled());
  }
  // The players are told that somebody sees them.
  await bob.getByText('Rae is the referee and does not play. A referee sees where everyone is.').waitFor();
  assert.equal(await rae.getByRole('heading', { name: /^Players/ }).textContent(), 'Players 2');
  await rae.getByText('Everyone is ready.').waitFor();
  await rae.press('Make teams');
  await rae.getByRole('button', { name: 'No teams' }).waitFor();
  await rae.getByRole('button', { name: 'Shuffle the teams' }).or(rae.locator('.team').first()).first().waitFor();
  await rae.getByRole('button', { name: 'Rae plays as Referee. Change.' }).scrollIntoViewIfNeeded();
  await rae.screenshot({ path: `${SHOTS}/referee-teams.png` });
  await rae.press('No teams');
  await rae.getByRole('button', { name: /^Ada plays/ }).click();
  await rae.getByRole('button', { name: /^Blitz/ }).click();
  await rae.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await rae.press('Less: Head start for runners');
  await rae.getByRole('button', { name: 'Rae plays as Referee. Change.' }).scrollIntoViewIfNeeded();
  await rae.screenshot({ path: `${SHOTS}/referee-lobby.png` });
  await rae.press('Start the game');

  await rae.locator('.reveal').getByText('You see everyone, and nobody sees you.').waitFor();
  await rae.waitForTimeout(500);
  await rae.screenshot({ path: `${SHOTS}/referee-reveal.png` });
  await Promise.all([rae, ada, bob].map((page) => page.locator('.reveal').waitFor({ state: 'detached' })));
  assert.equal(await rae.locator('.side-chip').textContent(), 'Referee');
  // Both of them, all the time. On their own phones only the hunter shows.
  const everyone = rae.getByRole('list', { name: 'Everyone who plays' });
  await everyone.getByRole('button', { name: /^Ada/ }).getByText('Hunter').waitFor();
  await everyone.getByRole('button', { name: /^Bob/ }).getByText('Runner').waitFor();
  await rae.locator('.pip-hunter', { hasText: 'Ada' }).locator('b').first().waitFor();
  await rae.locator('.pip-runner', { hasText: 'Bob' }).locator('b').first().waitFor();
  assert.equal(await ada.locator('.pip-runner', { hasText: 'Bob' }).count(), 0);
  for (const page of [ada, bob]) assert.equal(await page.getByText('Rae', { exact: true }).count(), 0, 'the referee is on somebody’s map');
  await rae.screenshot({ path: `${SHOTS}/referee.png` });

  // Whoever strays comes to the front, before the hunters are told.
  await bob.stand(900, 0);
  await everyone.getByRole('button').first().getByText('Outside the zone').waitFor();
  await everyone.getByRole('button', { name: /^Bob/ }).click();
  await rae.waitForTimeout(1500);
  await rae.screenshot({ path: `${SHOTS}/referee-outside.png` });
  await rae.press('Messages', { exact: true });
  await rae.getByLabel('Write to everyone').fill('Bob, come back please');
  await rae.press('Send');
  for (const page of [ada, bob]) await page.locator('.toast').getByText('Rae to everyone: Bob, come back please').waitFor();
  await rae.press('Close');

  await rae.press('Pause the game');
  await bob.getByText('Stay where you are. Rae will start the clock again.').waitFor();
  await rae.screenshot({ path: `${SHOTS}/referee-paused.png` });
  await rae.press('Carry on');
  await bob.stand(8, 0);
  await everyone.getByText('Outside the zone').waitFor({ state: 'detached' });

  // Who decides when the two do not agree.
  await ada.press('Catch a runner');
  await ada.getByRole('dialog').getByRole('button', { name: /^Bob/ }).click();
  await bob.press('No, they did not');
  await rae.getByRole('dialog').getByText('Was Bob caught?').waitFor();
  await rae.screenshot({ path: `${SHOTS}/referee-judge.png` });
  await rae.press('Caught', { exact: true });
  await rae.getByRole('heading', { name: 'Hunters win' }).waitFor();
  await rae.getByText('You were the referee.').waitFor();
  await bob.getByText('Rae was the referee.').waitFor();
  await rae.press('Pause replay');
  await rae.screenshot({ path: `${SHOTS}/referee-results.png` });
  await rae.press('Leave');
  await rae.getByRole('button', { name: 'Start a game' }).waitFor();
}
