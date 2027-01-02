import assert from 'node:assert/strict';
import { SHOTS, SITE, metres, phone } from './kit.mjs';

/** A catch without a code: the runner says no, the host decides, and then a runner says yes. After that, a round where staying close is enough. */
export default async function catching() {
  const dan = await phone('catching-dan', { at: metres(-200, 0) });
  const ada = await phone('catching-ada', { at: metres(100, 0) });
  const bob = await phone('catching-bob', { at: metres(108, 0), colorScheme: 'dark' });
  await dan.goto(SITE);
  await dan.press('Start a game');
  await dan.getByLabel('Your name').fill('Dan');
  await dan.press('Make the game');
  await dan.locator('.big-code').waitFor();
  const code = new URL(dan.url()).pathname.slice(1);
  for (const [page, name] of [[ada, 'Ada'], [bob, 'Bob']]) {
    await page.goto(`${SITE}/${code}`);
    await page.getByLabel('Your name').fill(name);
    await page.press('Join game');
    await page.locator('.waiting-line').waitFor();
  }
  await dan.press('Draw the zone');
  await dan.press('Use this zone');
  await dan.getByText(/^Zone set/).waitFor();
  await dan.getByRole('button', { name: /^Ada plays/ }).click();
  await dan.getByRole('button', { name: /^Blitz/ }).click();
  await dan.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await dan.press('Less: Head start for runners');
  await dan.press('Start the game');
  await Promise.all([dan, ada, bob].map(async (p) => {
    await p.locator('.reveal').waitFor();
    await p.locator('.reveal').waitFor({ state: 'detached' });
  }));
  await bob.press('Menu');
  await bob.press('Voice off');
  await bob.press('Close');

  await ada.press('Catch a runner');
  await ada.screenshot({ path: `${SHOTS}/catch-who.png` });
  await ada.press('Bob', { exact: true });
  await ada.getByText('Asking Bob').waitFor();
  await bob.getByRole('heading', { name: 'Did Ada catch you?' }).waitFor();
  await bob.heard(/Ada says they caught you/);
  assert.equal(await dan.locator('dialog').count(), 0, 'the host was asked before the runner');
  await ada.screenshot({ path: `${SHOTS}/catch-asking.png` });
  await bob.screenshot({ path: `${SHOTS}/catch-asked.png` });
  await bob.press('No, they did not');
  await dan.getByRole('heading', { name: 'Was Bob caught?' }).waitFor();
  await dan.getByText('Bob says no').waitFor();
  await dan.getByText('Their phones were about 8 m apart').waitFor();
  await ada.getByText('Dan decides', { exact: true }).waitFor();
  await dan.screenshot({ path: `${SHOTS}/catch-judge.png` });
  await dan.press('Not caught');
  await dan.locator('dialog').waitFor({ state: 'detached' });
  await ada.locator('.problem').getByText('That one does not count. Bob is still in the game.').waitFor();
  await bob.getByText('That catch does not count. You are still in.').waitFor();
  // Naming one person after another must not be a way to find them.
  await ada.press('Dan', { exact: true });
  await ada.locator('.problem').getByText(/^Wait \d+ seconds? before you name someone again\./).waitFor();
  assert.equal(await dan.locator('dialog').count(), 0, 'someone was asked too soon');
  await ada.waitForTimeout(30_000);
  await ada.press('Bob', { exact: true });
  await bob.hold('Hold for yes');
  await dan.getByText('Bob was caught by Ada').waitFor();
  await ada.locator('dialog').waitFor({ state: 'detached' });
  await bob.locator('.side-chip.side-hunter').waitFor();

  await dan.press('Menu');
  await dan.press('End game');
  await dan.press('End it for everyone');
  await dan.press('Play again');
  await dan.getByRole('button', { name: /More rules/ }).click();
  await dan.getByRole('switch', { name: /^Catch by staying close/ }).click();
  await ada.getByText('A hunter who stays right next to a runner for 5 seconds catches them.').waitFor();
  await bob.stand(180, 0);
  await dan.press('Start the game');
  await bob.locator('.reveal').waitFor();
  await bob.locator('.reveal').waitFor({ state: 'detached' });
  await bob.stand(106, 0);
  await bob.getByText('Get away from Ada').waitFor();
  await bob.screenshot({ path: `${SHOTS}/catch-close.png` });
  await bob.stand(150, 0);
  await bob.getByText('Get away from Ada').waitFor({ state: 'detached' });
  assert.equal(await bob.locator('.side-chip.side-runner').count(), 1, 'caught although they got away');
  await bob.stand(105, 0);
  await dan.getByText('Bob was caught by Ada').waitFor();
  // The host moves the last runner, who was not caught by anybody.
  await dan.press('Menu');
  await dan.press(/^Players/);
  await dan.press(/^Dan \(you\)/);
  await dan.press('Hunter', { exact: true });
  await ada.getByText('Dan was made a hunter by the host').waitFor();
  await dan.getByText(/^Caught at .* by Ada, who stayed close$/).waitFor();
  await dan.getByText('moved by the host').waitFor();
  await dan.screenshot({ path: `${SHOTS}/catch-results.png` });
}
