import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { runnerImport } from 'vite';
import { SHOTS, SITE, metres, phone } from './kit.mjs';

/** A phone in a place with no signal has the map of the whole zone, also when the page is opened again. */
export default async function signal() {
  const ada = await phone('signal-ada', { at: metres(0, 0) });
  await ada.goto(SITE);
  // A new version throws away the files of the one before it, but not the map.
  assert.ok(await ada.evaluate(async () => {
    localStorage.setItem('skiddadle.mapAt', Date.now());
    for (const name of ['map', 'an older version']) await (await caches.open(name)).put('/x', new Response('x'));
    await navigator.serviceWorker.ready;
    while (await caches.has('an older version')) await new Promise((done) => setTimeout(done, 100));
    return caches.has('map');
  }), 'an update threw the map away');
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.press('Draw the zone');
  // Too large to be drawn up close while all of it is on the screen.
  await ada.getByRole('slider', { name: 'Size' }).fill('665');
  await ada.press('Use this zone');
  await ada.getByText('Zone set, 1.8 km wide').waitFor();
  await ada.getByText(/^23 min to walk across, /).waitFor();

  const bob = await phone('signal-bob', { at: metres(60, 60) });
  // The map keeps its picture, so that it can be read, and says when it was drawn. A screenshot will not do:
  // on some computers the map is missing from it.
  await bob.addInitScript(() => {
    const open = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, how) {
      return open.call(this, kind, /webgl/.test(kind) ? { ...how, preserveDrawingBuffer: true } : how);
    };
    const draw = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...how) {
      window.drawnAt = performance.now();
      return draw.apply(this, how);
    };
  });
  await bob.goto(ada.url());
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();

  await bob.screenshot({ path: `${SHOTS}/save-map.png` });
  await bob.press(/^Save the map/);
  await bob.getByText('Map saved.', { exact: false }).waitFor();
  assert.equal(await bob.getByRole('button', { name: /^Sav(e|ing) the map/ }).count(), 0);

  // Every tile that the zone needs, as the app itself works it out.
  const { module: { tilesFor } } = await runnerImport('./src/client/map/tiles.ts');
  const zone = await bob.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    return JSON.parse(localStorage.getItem('skiddadle.last')).state.game.zone;
  });
  const missing = async () => {
    const kept = await bob.evaluate(async () => (await (await caches.open('map')).keys()).map((r) => r.url));
    return [...tilesFor(zone).map((t) => `/${t}.pbf`), '/planet'].filter((end) => !kept.some((url) => url.endsWith(end)));
  };
  assert.deepEqual(await missing(), [], 'not all of the map was saved');
  await bob.evaluate(() => navigator.serviceWorker.ready.then(() => {}));

  /** Waits until the map has drawn something new and then rested. A blank one with a zone on it has up to 750 colours, a real one over 2,900. */
  const drawn = async (name, since, from = Date.now()) => {
    await bob.waitForFunction((since) => window.drawnAt > since && performance.now() - window.drawnAt > 1000, since);
    const [colours, picture] = await bob.evaluate(() => {
      const map = document.querySelector('.maplibregl-canvas');
      const copy = Object.assign(document.createElement('canvas'), { width: map.width, height: map.height });
      const pen = copy.getContext('2d');
      pen.drawImage(map, 0, 0);
      return [new Set(new Uint32Array(pen.getImageData(0, 0, map.width, map.height).data.buffer)).size, copy.toDataURL()];
    });
    // A slow computer may rest before it has read the tiles.
    if (colours <= 2000 && Date.now() - from < 15_000) return drawn(name, since, from);
    writeFileSync(`${SHOTS}/signal-${name}.png`, Buffer.from(picture.split(',')[1], 'base64'));
    assert.ok(colours > 2000, `the map is blank without signal: ${name} has ${colours} colours, and these are not kept: ${await missing()}`);
  };
  const now = () => bob.evaluate(() => performance.now());

  await bob.context().setOffline(true);
  for (const [name, x, y] of [['north', 195, 120], ['east', 330, 260], ['south', 195, 400], ['west', 60, 260]]) {
    await bob.mouse.move(x, y);
    let since = await now();
    for (let i = 0; i < 4; i++) await bob.mouse.wheel(0, -300);
    await drawn(name, since);
    since = await now();
    for (let i = 0; i < 4; i++) await bob.mouse.wheel(0, 300);
    await drawn('all', since);
  }
  await bob.reload();
  await bob.locator('.waiting-line').waitFor();
  await bob.locator('.offline').waitFor();
  await drawn('lobby', 0);
  await bob.context().setOffline(false);
  await bob.locator('.offline').waitFor({ state: 'detached' });

  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  const less = ada.getByRole('button', { name: 'Less: Head start for runners' });
  for (let i = 0; i < 12 && await less.isEnabled(); i++) await less.click();
  await ada.press('Start the game');
  await bob.locator('.side-chip').waitFor();
  await bob.locator('.reveal').waitFor({ state: 'detached' });
  await bob.context().setOffline(true);
  await bob.reload();
  await bob.locator('.side-chip').waitFor();
  await drawn('game', 0);
  assert.equal(await bob.evaluate(() => window.awake), 1, 'the screen is not held on');

  // Out of the zone and back in again, while nobody else can know. His own phone does.
  await bob.getByText('Your route is kept for the replay').waitFor();
  await bob.forget();
  await bob.stand(0, 1100);
  await bob.locator('.alarm').getByText('Get back in the zone').waitFor();
  await bob.felt('400,100,400,100,700');
  await bob.screenshot({ path: `${SHOTS}/alarm-no-signal.png` });
  // A step is written down every five seconds.
  await bob.waitForTimeout(5500);
  await bob.stand(0, 1110);
  await bob.waitForTimeout(500);
  await bob.stand(60, 60);
  await bob.locator('.alarm').waitFor({ state: 'detached' });
  await bob.context().setOffline(false);
  await bob.locator('.offline').waitFor({ state: 'detached' });

  // The replay has that walk in it, though it was told only afterwards.
  await ada.press('Menu');
  await ada.press('End game');
  await ada.press('End it for everyone');
  await bob.getByRole('button', { name: /^What happened/ }).waitFor();
  const north = metres(0, 1000).latitude;
  await bob.waitForFunction((north) => Object.entries(localStorage).some(([key, value]) =>
    key.startsWith('skiddadle.history.') && JSON.parse(value).route.some(([lat]) => lat > north)), north);
}
