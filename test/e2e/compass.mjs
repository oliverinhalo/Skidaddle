import assert from 'node:assert/strict';
import { MID, SHOTS, SITE, metres, phone } from './kit.mjs';

/** Two phones: a hunter with only a compass to go by, and a runner who has two objectives to reach. */
export default async function compass() {
  const sensors = ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'];
  const ada = await phone('compass-ada', { permissions: sensors });
  const bob = await phone('compass-bob', { at: metres(0, 200), colorScheme: 'dark', permissions: sensors });
  // There is no compass here to turn, so say what one would.
  for (const page of [ada, bob]) {
    page.face = (way) => page.evaluate((alpha) => {
      clearInterval(window.turning);
      window.turning = setInterval(() => window.dispatchEvent(
        new DeviceOrientationEvent('deviceorientationabsolute', { alpha, beta: 40, gamma: 0, absolute: true })), 20);
    }, 360 - way);
  }
  // Where the objectives are, as the runner's phone is told.
  let open = [];
  bob.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    const m = payload !== 'pong' && JSON.parse(payload);
    if (m.t === 'state') open = m.game.objectives?.open ?? [];
  }));

  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  await bob.goto(`${SITE}/${code}`);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.press(/^Objectives/);
  for (let i = 0; i < 3; i++) await ada.press('Less: How many objectives');
  await ada.press(/^Compass only/);
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  for (let i = 0; i < 3; i++) await ada.press('Less: Ping runners every');
  await bob.getByText('Runners must reach all 2 objectives').waitFor();
  await ada.locator('.modes').scrollIntoViewIfNeeded();
  await ada.screenshot({ path: `${SHOTS}/modes.png` });
  await bob.getByText(/^Compass only\./).waitFor();
  await ada.press('Start the game');
  await bob.locator('.reveal').getByText('Reach all 2 objectives').waitFor();
  // Bob waits well away from both, or he would take one before anyone looks. Two can never be in the way of all three.
  // The compass only counts in steps of 25 m.
  const away = (o, north) => Math.hypot((o.lng - MID.longitude) * 111_195 * Math.cos((MID.latitude * Math.PI) / 180), (o.lat - MID.latitude) * 111_195 - north);
  const north = [200, 100, 275].find((m) => open.every((o) => away(o, m) > 36));
  await bob.stand(0, north);
  await bob.locator('.reveal').waitFor({ state: 'detached' });

  // The hunter gets a direction at the ping, on a compass that comes up by itself, and no spot on the map.
  await ada.face(90);
  await ada.locator('.needle-lead').waitFor({ timeout: 30_000 });
  await ada.locator('.reading').getByText(`${north} m`).waitFor();
  await ada.getByText('You are facing east').waitFor();
  assert.ok(await ada.locator('.talk-row').isVisible(), 'talking has to work with the compass open');
  await ada.locator('.reading').getByText('to your left').waitFor();
  await ada.face(0);
  await ada.locator('.reading').getByText('ahead', { exact: true }).waitFor();
  await ada.locator('.dial.lined').waitFor();
  await ada.waitForTimeout(500);
  await ada.screenshot({ path: `${SHOTS}/compass-only.png` });
  // The smallest phone, with the most buttons there can be: a host with objectives.
  const clear = async (where) => {
    // All in one picture, because the card may grow between two questions.
    const [tools, score, panel] = await ada.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(() =>
      done(['.map-tools', '.score', '.panel'].map((what) => document.querySelector(what).getBoundingClientRect().toJSON()))))));
    assert.ok(tools.top >= score.bottom && tools.bottom <= panel.top + 1 && tools.left >= 0, `the buttons do not fit on ${where}: ${JSON.stringify({ score: score.bottom, tools: [tools.left, tools.top, tools.bottom], panel: panel.top })}`);
  };
  await ada.setViewportSize({ width: 320, height: 568 });
  await ada.waitForTimeout(500);
  await clear('the compass');
  const dial = await ada.locator('.dial').boundingBox();
  assert.ok(dial.width > 180, `the dial is only ${dial.width}px wide`);
  await ada.screenshot({ path: `${SHOTS}/compass-320.png` });
  // Back leaves the compass and not the game.
  await ada.goBack();
  await ada.locator('.compass').waitFor({ state: 'detached' });
  await ada.locator('.pip-control b').nth(1).waitFor();
  await ada.waitForTimeout(500);
  await clear('the map');
  await ada.screenshot({ path: `${SHOTS}/map-320.png` });
  await ada.getByText('A new direction is in').waitFor();
  await ada.setViewportSize({ width: 390, height: 844 });
  assert.equal(await ada.locator('.pip-runner, .pip-ping').count(), 0, 'a compass-only hunter was shown a spot');
  assert.equal(await ada.locator('.pip', { hasText: 'talking' }).count(), 0, 'talking gave a runner away');

  // The map turns with the runner, so the way they face stays at the top.
  await bob.press('Follow me');
  await bob.press('Turn the map with me');
  await bob.face(120);
  await bob.waitForFunction(() => Math.abs(parseFloat(document.querySelector('.pip-me.moving')?.style.getPropertyValue('--heading') ?? '99')) < 2);

  for (const left of [1, 0]) {
    const spot = open[0];
    await bob.context().setGeolocation({ latitude: spot.lat, longitude: spot.lng, accuracy: 6 });
    await bob.getByText('Stay here').waitFor();
    if (!left) break;
    await bob.waitForTimeout(6000);
    await bob.screenshot({ path: `${SHOTS}/objective.png` });
    await bob.getByText('You took an objective. 1 to go.').waitFor({ timeout: 25_000 });
    await ada.getByText('The runners took an objective. 1 to go.').waitFor();
    await bob.getByText('1 of 2 taken').waitFor();
  }
  await bob.getByRole('heading', { name: 'Runners win' }).waitFor({ timeout: 30_000 });
  await ada.getByText(/^All 2 objectives taken in \d+:\d\d$/).waitFor();
  await bob.getByText('Got away').waitFor();
  await bob.waitForTimeout(800);
  await bob.screenshot({ path: `${SHOTS}/objectives-won.png` });
}
