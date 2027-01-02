// Plays whole games in real browsers against the built site. Run `npm run build` first, then `npm run e2e`.
import { darkBetween } from '../src/client/sun.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect, createServer as createTcp } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { runnerImport } from 'vite';
import { experimental_readRawConfig as readConfig } from 'wrangler';
import { codeAt } from '../src/server/totp.ts';
import { outside } from './outside.ts';

const PORT = Number(process.env.PORT ?? 8792);
const SITE = `http://localhost:${PORT}`;
const SHOTS = 'test-results';
const MID = { latitude: 51.5073, longitude: -0.1657 };
const metres = (east, north) => ({
  latitude: MID.latitude + north / 111_195,
  longitude: MID.longitude + east / (111_195 * Math.cos((MID.latitude * Math.PI) / 180)),
  accuracy: 6,
});

mkdirSync(SHOTS, { recursive: true });
/** The speech model, which only Cloudflare has. This one is told what to hear, and keeps what it was sent. No words, and it fails. */
const model = { words: null, sent: [] };
const listener = createServer(async (req, res) => {
  model.sent.push(JSON.parse(Buffer.concat(await req.toArray()).toString()));
  res.statusCode = model.words === null ? 500 : 200;
  res.end(JSON.stringify({ text: model.words }));
});
await new Promise((done) => listener.listen(0, '127.0.0.1', done));
/** Email and payments, which only ever get as far as this. */
const out = await outside();
const scratch = mkdtempSync(join(tmpdir(), 'skiddadle-'));
const { ai, ...config } = readConfig({ config: 'wrangler.jsonc' }).rawConfig;
writeFileSync(join(scratch, 'wrangler.json'), JSON.stringify({
  ...config,
  main: resolve('test/model.ts'),
  assets: { ...config.assets, directory: resolve(config.assets.directory) },
  services: [{ binding: ai.binding, service: config.name, entrypoint: 'Model' }],
  vars: { WORDS: `http://127.0.0.1:${listener.address().port}`, DEV_UNPAID_HOSTING: 'true', ADMIN_EMAIL: 'boss@example.com', OUTSIDE: out.url, RESEND_API_KEY: 'test', SUMUP_API_KEY: 'test', SUMUP_MERCHANT_CODE: 'TEST' },
}));
const server = spawn(
  process.execPath,
  ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--config', join(scratch, 'wrangler.json'), '--port', String(PORT), '--inspector-port', '0',
    '--persist-to', scratch, '--show-interactive-dev-session=false'],
  { stdio: 'ignore', detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
);
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' };
/**
 * What the microphone hears: something like syllables, five a second and each at its own height. The browser's own stand-in
 * beeps once a second, so how much of it was sent before a button was let go came down to luck.
 */
function babble() {
  const [rate, seconds] = [16_000, 10];
  const file = Buffer.alloc(44 + rate * seconds * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(file.length - 44, 40);
  for (let i = 0; i < rate * seconds; i++) {
    const [t, syllable] = [i / rate, Math.floor((i / rate) * 5)];
    const loud = Math.sin(Math.PI * ((t * 5) % 1)) ** 2;
    file.writeInt16LE(Math.round(12_000 * loud * Math.sin(2 * Math.PI * (180 + ((syllable * 67) % 400)) * t)), 44 + i * 2);
  }
  const path = join(scratch, 'babble.wav');
  writeFileSync(path, file);
  return path;
}
const browser = await chromium.launch({
  ...(proxy ? { proxy } : {}),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${babble()}`],
});
const pages = [];
const broken = [];

async function phone(name, { at = metres(0, 0), ...options } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-GB',
    geolocation: at, permissions: ['geolocation'],
    // Map tiles come from outside, and some networks re-sign traffic.
    ignoreHTTPSErrors: true,
    ...options,
  });
  // The search service is someone else's, so tests use a canned answer.
  await context.route('**/api/places?**', (route) => route.fulfill({
    json: { places: [{ name: 'Hyde Park', where: 'London', lat: 51.507, lng: -0.165, radius: 500 }] },
  }));
  // Remembers every buzz, since there is no phone here to feel one.
  await context.addInitScript(() => {
    // Tests run as a visitor who has already answered the cookie banner.
    try { localStorage.setItem('skiddadle.cookie-consent', 'reject'); } catch {}
    window.buzzes = [];
    navigator.vibrate = (pattern) => !!window.buzzes.push([pattern].flat().join());
    // And everything said out loud.
    window.said = [];
    speechSynthesis.speak = (line) => void window.said.push(line.text);
    // And whether the screen is being held on.
    window.awake = 0;
    if (navigator.wakeLock) navigator.wakeLock.request = async () => {
      window.awake++;
      return Object.assign(new EventTarget(), { released: false, release: async () => void window.awake-- });
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => broken.push(`${name}: ${e.message}`));
  // Something the page needs and the policy does not allow.
  page.on('console', (it) => { if (/content security policy/i.test(it.text())) broken.push(`${name}: ${it.text()}`); });
  pages.push([name, page]);
  return Object.assign(page, {
    stand: (east, north) => context.setGeolocation(metres(east, north)),
    felt: (pattern) => page.waitForFunction((p) => window.buzzes.includes(p), pattern),
    heard: (words) => page.waitForFunction((w) => window.said.some((line) => new RegExp(w).test(line)), words.source, { timeout: 25_000 }),
    forget: () => page.evaluate(() => void (window.buzzes = [])),
    // Until it has worked, which takes away the button. A busy computer may see a press of a fixed time as a shorter one.
    hold: async (name) => {
      const button = page.getByRole('button', { name });
      await button.hover();
      await page.mouse.down();
      await button.waitFor({ state: 'detached' });
      await page.mouse.up();
    },
    // Where these are once the map has stopped gliding. A busy computer draws few frames, so this counts frames and not time.
    still: (...what) => page.evaluate((selectors) => new Promise((done) => {
      let [last, same] = ['', 0];
      const look = () => {
        const boxes = selectors.map((one) => document.querySelector(one)?.getBoundingClientRect().toJSON());
        const here = JSON.stringify(boxes);
        same = here === last && boxes.every(Boolean) ? same + 1 : 0;
        last = here;
        if (same < 10) requestAnimationFrame(look);
        else done(boxes);
      };
      look();
    }), what),
    press: (label, { trial, ...options } = {}) => page.getByRole('button', { name: label, ...options }).click({ trial }),
  });
}

/** Ways in: the code on the host's screen, a browser on a phone that has the app or does not, and being heard once there. */
/** Moves a finger up or down the screen, as the browser itself would get it. */
async function drag(page, x, from, to) {
  const finger = await page.context().newCDPSession(page);
  const touch = (type, y) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', from);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', from + ((to - from) * i) / 10);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
  await finger.detach();
}
/** Waits until the tall card is up or down and still, and says how far it is scrolled. */
async function cardIs(page, up) {
  await page.waitForFunction((up) => {
    const card = document.querySelector('.tall');
    return card.hasAttribute('data-up') === up && !card.hasAttribute('data-moves');
  }, up);
  return page.evaluate(() => {
    const card = document.querySelector('.tall');
    // An iPhone does not scroll anything that lets touches through.
    if (getComputedStyle(card).pointerEvents === 'none') throw new Error('an iPhone could not scroll the card');
    return { top: card.getBoundingClientRect().top, scrolled: card.scrollTop, bar: innerHeight - (document.querySelector('.start-bar')?.getBoundingClientRect().bottom ?? innerHeight) };
  });
}

async function door() {
  const ada = await phone('ada-door');
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);

  // The host finds out whether this phone can be heard.
  await ada.getByText('Turn your sound on').waitFor();
  await ada.press('Play a sound');
  await ada.getByText('Did you hear that?').waitFor();
  await ada.screenshot({ path: `${SHOTS}/sound.png` });
  await ada.press('Play it again');
  await ada.press('I heard it');
  await ada.getByText('Did you hear that?').waitFor({ state: 'detached' });
  await ada.reload();
  await ada.locator('.players').waitFor();
  assert.equal(await ada.getByText('Turn your sound on').count(), 0, 'it asks again about a sound that was heard');

  await ada.locator('.big-code').click();
  await ada.locator('.qr path[d^="M"]').waitFor();
  // On a busy computer the sheet is still on its way up, and the picture would have only part of the code.
  await ada.locator('.qr').evaluate((qr) => Promise.allSettled(qr.closest('dialog').getAnimations({ subtree: true }).map((a) => a.effect.getTiming().iterations !== Infinity && a.finished)));
  const shown = `data:image/png;base64,${(await ada.locator('.qr').screenshot()).toString('base64')}`;

  // Bob points a camera at it, first at something else, and not quite straight.
  const bob = await phone('bob-door');
  await bob.addInitScript((shown) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const table = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
      const g = table.getContext('2d');
      const code = Object.assign(new Image(), { src: shown });
      await code.decode();
      const from = Date.now();
      window.camera = table.captureStream(30);
      setInterval(() => {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = '#454';
        g.fillRect(0, 0, 1280, 720);
        if (Date.now() - from < 700) return;
        g.translate(640, 360);
        g.rotate(0.3);
        g.drawImage(code, -180, -180, 360, 360);
      }, 40);
      return window.camera;
    };
  }, shown);
  await bob.goto(SITE);
  await bob.press('Join a game');
  await bob.press('Scan it instead');
  await bob.locator('.scanner video').waitFor();
  await bob.locator('.joining .code').waitFor();
  assert.equal(await bob.locator('.joining .code').textContent(), code);
  await bob.getByText('Ada’s game').waitFor();
  await bob.getByText('You are the first to arrive.').waitFor();
  assert.ok(await bob.evaluate(() => window.camera.getTracks().every((track) => track.readyState === 'ended')), 'the camera is still on');
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();
  await bob.press('Not now');
  await bob.getByText('Turn your sound on').waitFor({ state: 'detached' });

  // Browsers on phones offer the app. Android's comes back with a question mark if there is none.
  const agent = (inside) => `Mozilla/5.0 (${inside}) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36`;
  const android = await phone('android-door', { userAgent: agent('Linux; Android 16; Pixel 9') });
  await android.goto(`${SITE}/${code}`);
  const link = await android.getByRole('link', { name: /^Open in the app/ }).getAttribute('href');
  assert.ok(link.startsWith(`intent://localhost:${PORT}/${code}#Intent;scheme=https;package=app.skiddadle;`), link);
  await android.goto(decodeURIComponent(link.match(/S\.browser_fallback_url=([^;]+);end$/)[1]));
  await android.locator('.joining .code').waitFor();
  assert.equal(await android.getByText('Open in the app').count(), 0, 'it offers an app that is not there');
  const iphone = await phone('iphone-door', { userAgent: agent('iPhone; CPU iPhone OS 26_1 like Mac OS X') });
  await iphone.goto(`${SITE}/${code}`);
  assert.equal(await iphone.getByRole('link', { name: /^Open in the app/ }).getAttribute('href'), `skiddadle://join/${code}`);
  await iphone.screenshot({ path: `${SHOTS}/open-in-app.png` });

  // The Android app looks for itself. Links have opened a browser for an hour here, and the phone is turned right down.
  const app = await phone('app-door');
  await inTheApp(app, { allowed: 'yes', on: true, sends: true, listens: true }, undefined, { level: 0, open: false });
  await app.addInitScript(() => localStorage.setItem('skiddadle.links.shut', String(Date.now() - 3600_000)));
  await app.goto(SITE);
  await app.locator('.update-line').waitFor();
  await app.screenshot({ path: `${SHOTS}/links.png` });
  await app.locator('.update-line').click();
  await app.locator('.update-line').waitFor({ state: 'detached' });
  await app.goto(`${SITE}/${code}`);
  await app.locator('.joining .code').waitFor();
  assert.equal(await app.getByText('Open in the app').count(), 0, 'the app offers itself');
  await app.getByLabel('Your name').fill('Cat');
  await app.press('Join game');
  await app.press('Turn on location');
  await app.getByText('Your phone is turned down').waitFor();
  await app.screenshot({ path: `${SHOTS}/turned-down.png` });
  await app.press('Turn it up');
  await app.getByText('Your phone is turned down').waitFor({ state: 'detached' });
  assert.equal(await app.evaluate(() => window.set.level), 0.7);
}

/** Three phones: draw a zone, join by link and by code, call, tag, give up, replay, go again. */
async function friends() {
  const ada = await phone('ada');
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  // Drawing the code to scan takes a download of its own.
  await ada.locator('.big-code').click();
  await ada.locator('.qr path[d^="M"]').waitFor();
  await ada.screenshot({ path: `${SHOTS}/qr.png` });
  await ada.press('Close');

  await ada.press('Draw the zone');
  await ada.getByLabel('Find a place').fill('hyde park');
  await ada.press('Search', { exact: true });
  await ada.getByRole('button', { name: /^Hyde Park/ }).click();
  assert.equal(await ada.evaluate(() => document.activeElement.textContent), 'Search', 'the keyboard lost its place after a search');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();

  const bob = await phone('bob', { at: metres(60, 60), colorScheme: 'dark' });
  await bob.goto(`${SITE}/${code}`);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();

  const cat = await phone('cat', { at: metres(-60, 40) });
  await cat.goto(SITE);
  await cat.press('Join a game');
  const box = cat.getByLabel('Game code');
  // An iPhone lays its keyboard over the page, and says so only here.
  const keyboard = (high) => cat.evaluate((high) => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight - high });
    visualViewport.dispatchEvent(new Event('resize'));
  }, high);
  await keyboard(336);
  await cat.waitForFunction(() => document.querySelector('.sheet .slab').getBoundingClientRect().bottom <= innerHeight - 336, null, { timeout: 5000 });
  assert.ok(await cat.evaluate(() => document.querySelector('.cells').getBoundingClientRect().top > 0), 'the code is off the screen');
  await keyboard(0);
  const letters = async () => (await cat.locator('.cells i').allTextContents()).join('');
  await box.pressSequentially('bc');
  await box.evaluate((it) => it.setSelectionRange(0, 0));
  await cat.keyboard.type('d');
  assert.equal(await letters(), 'BCD', 'letters do not go where they show');
  await box.tap({ position: { x: 10, y: 20 } });
  await cat.keyboard.type('fa');
  assert.equal(await letters(), 'BCDFA', 'a tap on the first letter moved the next one');
  await cat.locator('.sheet [role=alert]', { hasText: 'no vowels' }).waitFor();
  await box.fill(code.toLowerCase());
  await cat.getByText(/^Ada’s game/).waitFor();
  // Next on the keyboard.
  await box.press('Enter');
  assert.ok(await cat.getByLabel('Your name').evaluate((it) => it === document.activeElement), 'the keyboard did not go on to the name');
  await cat.getByLabel('Your name').fill('Cat');
  await cat.press('Join', { exact: true });
  await cat.locator('.waiting-line').waitFor();

  const rest = await cardIs(ada, false);
  await drag(ada, 200, 700, 480);
  const up = await cardIs(ada, true);
  assert.ok(up.top < rest.top - 200 && up.scrolled === 0 && Math.abs(up.bar) < 1 && Math.abs(rest.bar) < 1, `the card did not come up: ${JSON.stringify({ rest, up })}`);
  await drag(ada, 200, 650, 350);
  await ada.waitForFunction(() => document.querySelector('.tall').scrollTop > 100);
  // The list glides on for a while after a flick.
  await ada.waitForFunction(() => {
    const card = document.querySelector('.tall');
    window.calm = card.scrollTop === 0 ? (window.calm ?? 0) + 1 : 0;
    card.scrollTo(0, 0);
    return window.calm > 10;
  });
  await drag(ada, 200, 200, 480);
  assert.equal((await cardIs(ada, false)).top, rest.top, 'the card did not go back to where it was');
  await ada.press('Show all of this');
  await cardIs(ada, true);
  await ada.press('Show the map');
  await cardIs(ada, false);

  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  // Taps that come faster than any server can answer all count.
  const tapped = (label) => ada.evaluate(async (label) => {
    const button = document.querySelector(`[aria-label="${label}"]`);
    for (let i = 0; i < 3; i++) {
      button.click();
      await null;
    }
    return button.parentElement.querySelector('output').textContent;
  }, label);
  assert.equal(await tapped('More: Game length'), '30 min', 'quick taps were lost');
  assert.equal(await tapped('Less: Game length'), '10 min', 'quick taps were lost');
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  for (let i = 0; i < 3; i++) await ada.press('Less: Ping runners every');
  await ada.getByRole('switch', { name: /Caught runners become hunters/ }).click();
  await ada.press('Start the game');

  await ada.locator('.side-chip.side-hunter').waitFor();
  await bob.locator('.side-chip.side-runner').waitFor();
  await bob.locator('.reveal').waitFor({ state: 'detached' });
  // Hunters know nothing until the ping, then get both runners.
  assert.equal(await ada.locator('.pip-runner, .pip-ping').count(), 0, 'the hunter saw a runner before any ping');
  await bob.press('Messages');
  await bob.press('Hunter near me');
  await cat.getByText('Bob: Hunter near me').waitFor();
  assert.equal(await ada.getByText('Bob: Hunter near me').count(), 0, 'the hunter heard a runner call');

  await ada.locator('.targets li').nth(1).waitFor({ timeout: 30_000 });
  assert.equal(await ada.locator('.pip-runner').count(), 0, 'the hunter saw a runner live');
  await bob.locator('.pip-hunter b').first().waitFor();

  // Bob marks a spot from the menu and Cat by holding the map. Only runners see either.
  await bob.press('Messages');
  await bob.press('Mark a spot');
  await bob.locator('.map').click({ position: { x: 150, y: 420 } });
  await cat.getByRole('button', { name: /^Bob\u2019s mark/ }).waitFor();
  await cat.screenshot({ path: `${SHOTS}/mark.png` });
  await cat.mouse.move(120, 400);
  await cat.mouse.down();
  // As on a slow phone: too busy to notice how long it has been until the finger is up again.
  await cat.evaluate(() => void setTimeout(() => {
    const from = performance.now();
    while (performance.now() - from < 900);
  }, 300));
  await cat.waitForTimeout(800);
  await cat.mouse.up();
  await bob.getByRole('button', { name: /^Cat\u2019s mark/ }).waitFor();
  assert.equal(await ada.locator('.pip-mark, .mark-line').count(), 0, 'the hunter saw a runner\u2019s mark');

  // One buzz with a hunter near, two when close, three when right there, and one more to say they are gone.
  await bob.felt('120');
  for (const page of [ada, bob]) {
    assert.deepEqual(await page.evaluate(() => window.said), [], 'a phone spoke before anyone asked it to');
    await page.press('Menu');
    await page.press('Voice off');
    await page.heard(/^Voice on$/);
    await page.press('Close');
  }
  await ada.heard(/^(Bob|Cat), \d+ metres, .*(Bob|Cat), \d+ metres/);
  await bob.press('Pocket screen');
  await bob.locator('.pocket').getByText('Hunter', { exact: false }).last().waitFor();
  await bob.forget();
  await bob.stand(35, 35);
  await bob.felt('75,100,75');
  await bob.stand(15, 15);
  await bob.felt('50,60,50,60,90');
  await bob.heard(/^Hunter, (\d+ metres, \w+|right next to you)/);
  assert.equal(await bob.evaluate(() => window.buzzes.filter((b) => b === '75,100,75').length), 1, 'the same warning came twice');
  await bob.screenshot({ path: `${SHOTS}/pocket.png` });
  await bob.stand(5000, 0);
  await bob.felt('13');
  await bob.locator('.pocket').getByText('Get back in the zone').waitFor();
  await bob.heard(/^Outside the zone. Go \w+/);
  await bob.hold('Hold to open');
  await bob.locator('.pocket').waitFor({ state: 'detached' });
  await bob.getByText('Get back in the zone').waitFor();
  await bob.stand(60, 60);
  await bob.getByText('Get back in the zone').waitFor({ state: 'detached' });

  await bob.press('Caught?');
  const tag = await bob.locator('.tag-code').textContent();
  await ada.press('Catch a runner');
  await ada.press('Their code');
  for (const digit of tag) await ada.locator('.keypad').getByRole('button', { name: digit, exact: true }).click();
  await bob.getByText(/You are out of this one/).waitFor();

  // Losing the page mid-game puts you straight back in, from the link or from the home page.
  await cat.reload();
  await cat.locator('.side-chip.side-runner').waitFor();
  await cat.goto(SITE);
  await cat.press(`Back to game ${code}`);
  await cat.locator('.side-chip.side-runner').waitFor();
  await cat.press('Caught?');
  await cat.hold(/Or hold/);

  // A cheer for whoever won, and nothing is left of it.
  await ada.locator('.confetti').waitFor();
  for (const p of [ada, bob, cat]) await p.getByRole('heading', { name: 'Hunters win' }).waitFor();
  for (const p of [bob, cat]) assert.equal(await p.locator('.confetti').count(), 0);
  await ada.locator('.confetti').waitFor({ state: 'detached' });
  await bob.getByRole('button', { name: /^First caught, .*Bob/ }).click();
  await bob.waitForTimeout(900);
  await bob.screenshot({ path: `${SHOTS}/moments.png` });
  // Nobody here has an account, and that is the only case in which all of it goes.
  await cat.getByText('With a free account you can watch the replay again').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await cat.getByText('Everyone’s locations are deleted within 6 hours.').waitFor();
  await cat.waitForTimeout(400);
  await cat.screenshot({ path: `${SHOTS}/keep-outdoors.png` });
  await ada.locator('.pip-hunter b').first().waitFor();
  await ada.press('Share the result');
  // The chase as a video, which plays while it is being made.
  await ada.getByRole('button', { name: /^Ready in \d+ s$/ }).waitFor();
  // A phone that is busy takes longer over it, and so does a busy computer.
  await ada.getByRole('button', { name: /^Ready in [4-8] s$/ }).waitFor({ timeout: 40_000 });
  await ada.screenshot({ path: `${SHOTS}/clip.png` });
  const clip = ada.locator('video.poster');
  await clip.waitFor({ timeout: 40_000 });
  const [width, height, bytes, type] = await clip.evaluate(async (video) => {
    if (!video.videoWidth) await new Promise((done) => video.addEventListener('loadeddata', done, { once: true }));
    const { size, type } = await (await fetch(video.src)).blob();
    return [video.videoWidth, video.videoHeight, size, type];
  });
  assert.deepEqual([width, height], [720, 900]);
  assert.ok(bytes > 50_000 && /^video\//.test(type), `the video is ${bytes} bytes of ${type}`);
  await ada.press('Picture');
  const poster = ada.getByAltText(/^Poster/);
  await poster.waitFor();
  assert.deepEqual(await poster.evaluate((img) => img.decode().then(() => [img.naturalWidth, img.naturalHeight])), [1080, 1350]);
  await ada.screenshot({ path: `${SHOTS}/poster.png` });
  // As tall as Safari on an iPhone leaves it, with its bars showing. The way to send it on is there without looking for it.
  await ada.setViewportSize({ width: 390, height: 664 });
  const send = await ada.locator('.poster-sheet .slab').boundingBox();
  assert.ok(send.y + send.height <= 664, `the button to share it ends at ${send.y + send.height} of 664`);
  await ada.setViewportSize({ width: 390, height: 844 });
  await ada.press('Close');
  await ada.press('Play again');
  await bob.locator('.waiting-line').waitFor();
}

/** Two phones, two rounds: stop for someone who needs help, keep score, and set up the same game again. */
async function rounds() {
  const ada = await phone('rounds-ada');
  // Ada's phone can be told that the zone has shrunk to this much of what it is.
  let shrunk = 1;
  await ada.routeWebSocket(/\/api\//, (ws) => {
    ws.connectToServer().onMessage((message) => {
      if (shrunk === 1 || typeof message !== 'string' || !message.startsWith('{"t":"state"')) return ws.send(message);
      const m = JSON.parse(message);
      const { c, r } = m.game.live.from;
      m.game.live.from = m.game.live.to = { c, r: r * shrunk };
      ws.send(JSON.stringify(m));
    });
  });
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  const bob = await phone('rounds-bob', { at: metres(50, 20), colorScheme: 'dark' });
  await bob.addInitScript(() => {
    navigator.getBattery = async () => Object.assign(new EventTarget(), { level: 0.14, charging: false });
  });
  await bob.goto(`${SITE}/${code}`);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();
  const [hers, his] = await Promise.all([ada, bob].map((page) => page.locator('.players-head').evaluate((e) => e.offsetHeight)));
  assert.equal(his, hers, 'a guest’s list of players sits right under its title');
  // Enough for a guest who has never played, also before there is a zone.
  await bob.getByText('The zone shrinks 4 times, down to 15% of its size.').waitFor();
  await bob.getByText('A ping shows hunters where every runner is. Runners see the hunters live.').waitFor();

  await ada.press('Draw the zone');
  await ada.locator('.ghost-tag').waitFor();
  // Where a spot is on the screen, going by the middle of the zone and the foot of the last circle.
  const [middle, foot] = await ada.still('.handle-centre', '.ghost-tag');
  const [x, y] = [middle.x + middle.width / 2, middle.y + middle.height / 2];
  const scale = (foot.y - y) / (Number((await ada.locator('.ghost-tag').textContent()).match(/\d+/)[0]) / 2);
  const tap = (east, north) => ada.touchscreen.tap(x + east * scale, y - north * scale);
  await ada.press('Off limits');
  await tap(80, 100);
  await ada.getByText('1 of 3 corners').waitFor();
  assert.ok(await ada.getByRole('button', { name: 'Use this zone' }).isDisabled(), 'an area with one corner was let through');
  for (const [east, north] of [[180, 100], [180, 180], [80, 180]]) await tap(east, north);
  assert.equal(await ada.getByRole('img', { name: /^Corner \d of the area$/ }).count(), 4);
  await ada.screenshot({ path: `${SHOTS}/off-limits.png` });
  await ada.press('Remove');
  await ada.getByText('0 of 5').waitFor();
  await ada.press('Undo');
  await ada.press('Done');
  await ada.getByText('1 of 5').waitFor();
  // Back goes up to the zone, and the area stays.
  await ada.goBack();
  await ada.getByRole('slider', { name: 'Size' }).waitFor();

  // Where it ends is a secret until the host picks a spot, and then everybody sees it.
  await ada.press('End', { exact: true });
  await ada.getByText('A secret', { exact: true }).waitFor();
  await tap(-120, -60);
  await ada.getByText('Everyone will see this spot').waitFor();
  const [ends] = await ada.still('.handle-end');
  assert.ok(Math.hypot(ends.x + ends.width / 2 - (x - 120 * scale), ends.y + ends.height / 2 - (y + 60 * scale)) < 3, 'it does not end where the host tapped');
  await ada.locator('.ghost-tag').getByText(/^Ends here/).waitFor();
  await ada.screenshot({ path: `${SHOTS}/zone-end.png` });
  await ada.press('Keep it a secret');
  await ada.getByText('A secret', { exact: true }).waitFor();
  // Somewhere else, because twice in the same place is a double tap to the map if it is quick.
  await tap(-120, 60);
  await ada.getByText('Everyone will see this spot').waitFor();
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();
  await ada.getByText('1 area off limits', { exact: false }).waitFor();
  await bob.getByText(/^One area is off limits, hatched on the map/).waitFor();
  await ada.getByText('where you chose', { exact: false }).waitFor();
  await bob.getByText(/It ends at the spot on the map/).waitFor();
  await bob.locator('.ghost-tag').getByText(/^Ends here/).waitFor();
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  // A zone drawn before the phone knew where it was can be far away.
  await ada.stand(0, 900);
  await ada.getByText('You are outside the zone.').waitFor();
  await ada.stand(0, 0);
  // Ada can still tell him to charge it.
  await ada.getByText('Bob’s battery is at 14%.').waitFor();
  await ada.locator('.players').getByText('Battery 14%').waitFor();
  // Nobody is told off during a head start, so there is none.
  await ada.getByRole('button', { name: /More rules/ }).click();
  const less = ada.getByRole('button', { name: 'Less: Head start for runners' });
  for (let i = 0; i < 12 && await less.isEnabled(); i++) await less.click();
  await ada.press('Start the game');
  // There is no head start to wait for.
  await ada.locator('.reveal').getByText('Catch them all before time is up.').waitFor();
  await bob.locator('.reveal').waitFor({ state: 'detached' });
  await bob.getByText('Your battery is at 14%.', { exact: false }).waitFor();

  await bob.locator('.ghost-tag').getByText('Ends here', { exact: true }).waitFor();
  // The words are under whoever stands there. Null while he is beside them.
  const onTop = () => bob.evaluate(() => {
    const [me, words] = ['.pip-me b', '.ghost-tag span'].map((it) => document.querySelector(it));
    const { x, y, width, height } = me.getBoundingClientRect(), { left, right, top, bottom } = words.getBoundingClientRect();
    const [east, south] = [x + width / 2, y + height / 2];
    if (east < left || east > right || south < top || south > bottom) return null;
    for (const it of [me, words]) it.style.pointerEvents = 'auto';
    return document.elementFromPoint(east, south) === me;
  });
  let above = null;
  for (let north = 10; north > -50 && above === null; north -= 8) {
    await bob.stand(-120, north);
    await bob.waitForTimeout(600);
    above = await onTop();
  }
  await bob.screenshot({ path: `${SHOTS}/ends-here.png` });
  assert.equal(above, true, 'the words where it ends cover a player');

  // Being in it is the same as being outside, and the way out is the short one.
  await bob.press('Menu');
  await bob.press('Voice off');
  await bob.press('Close');
  await bob.stand(130, 115);
  await bob.locator('.alarm').getByText('Off limits').waitFor();
  // As hard as it gets, and again until he is out.
  await bob.felt('400,100,400,100,700');
  await bob.forget();
  await bob.heard(/^Off limits. Go south$/);
  await bob.felt('400,100,400,100,700');
  await bob.getByText('Way out').waitFor();
  await bob.screenshot({ path: `${SHOTS}/off-limits-alarm.png` });
  await bob.stand(50, 20);
  await bob.locator('.alarm').waitFor({ state: 'detached' });

  // How far apart these two are on Ada's map says how close it is.
  const close = async () => {
    const [me, end] = await ada.still('.pip-me', '.ghost-tag');
    return Math.hypot(end.x - me.x, end.y - me.y);
  };
  const usual = await close();
  // Pressed while the menu is still sliding up, as somebody in a hurry does. It is stopped on its way for as long as that takes.
  const halfway = await bob.addStyleTag({ content: '.sheet[open] { animation-play-state: paused; animation-delay: -0.12s; }' });
  await bob.press('Menu');
  await bob.getByRole('button', { name: 'Hold if you need help' }).hover();
  await bob.mouse.down();
  await halfway.evaluate((style) => style.remove());
  await bob.getByText('Everyone can see you').waitFor();
  await bob.mouse.up();
  await ada.getByRole('button', { name: /^Bob needs help .* away$/ }).waitFor();
  await ada.locator('.pip-runner.exposed b').waitFor();
  assert.ok(await close() > usual * 1.5, 'the map did not go to whoever needs help');
  const stopped = await ada.locator('.clock b').textContent();
  await ada.waitForTimeout(2200);
  assert.equal(await ada.locator('.clock b').textContent(), stopped, 'the clock ran during a pause');
  await ada.screenshot({ path: `${SHOTS}/help-host.png` });
  await bob.screenshot({ path: `${SHOTS}/help-runner.png` });
  await bob.press('I am OK now');
  await bob.getByText('Ada will start the clock again', { exact: false }).waitFor();
  await ada.screenshot({ path: `${SHOTS}/paused.png` });
  await ada.press('Carry on');
  await bob.locator('.paused').waitFor({ state: 'detached' });
  await bob.getByText('The game is back on').first().waitFor();
  await ada.locator('.pip-runner').first().waitFor({ state: 'detached' });
  await ada.waitForTimeout(1300);
  assert.ok(Math.abs(await close() - usual) < 3, `the map stayed where the help was: ${await close()} and not ${usual}`);

  // It closes in with the zone, and is left alone once it has been moved by hand.
  const ask = async () => {
    await bob.press('Messages');
    await bob.press('Ask to talk to everyone');
    await bob.press('Close');
    await ada.press('No', { exact: true });
  };
  shrunk = 0.5;
  await ask();
  await ada.waitForTimeout(6000);
  const halved = await close();
  // Not quite twice as far apart, because the words stay the same size.
  assert.ok(halved > usual * 1.4, `the map did not close in with the zone: ${halved} after ${usual}`);
  await ada.mouse.move(60, 300);
  await ada.mouse.down();
  await ada.mouse.move(90, 330, { steps: 5 });
  await ada.mouse.up();
  shrunk = 1;
  await ask();
  await ada.waitForTimeout(2500);
  assert.ok(Math.abs(await close() - halved) < 3, `the map did not stay where it was put: ${await close()} after ${halved}`);

  // A record from an older version, with a part of it broken. It is put in now because a best is told only once.
  const remembered = (free) => bob.evaluate((free) => localStorage.setItem('skiddadle.record', JSON.stringify({ games: 3, far: 'broken', free })), free);
  await remembered(1);
  for (let round = 1; round <= 2; round++) {
    await ada.press('Menu');
    await ada.press('End game');
    await ada.press('End it for everyone');
    await ada.getByRole('heading', { name: 'Runners win' }).waitFor();
    for (const page of [ada, bob]) assert.deepEqual(await page.locator('.toast').allTextContents(), [], 'news of the game is on top of the result');
    if (round === 2) break;
    await bob.getByText('Your longest time free yet').waitFor();
    assert.equal(await ada.locator('.best').count(), 0, 'a first game was called a best');
    await remembered(3600_000);
    await ada.press('Play again');
    await bob.getByText(/3 points/).waitFor();
    await ada.press('Start the game');
    await ada.locator('.side-chip').waitFor();
    await ada.locator('.reveal').waitFor({ state: 'detached' });
  }
  await bob.getByRole('heading', { name: 'After 2 rounds' }).waitFor();
  assert.deepEqual(await bob.locator('.table li').allTextContents(), ['1Bob6', '2Ada0']);
  await bob.waitForTimeout(600);
  await bob.screenshot({ path: `${SHOTS}/rounds.png` });
  await cardIs(bob, false);
  await bob.press(/^What happened/);
  // It opens where it can be read, and anything picked from it shows on the map.
  assert.ok((await cardIs(bob, true)).scrolled > 0, 'the log opened out of sight');
  assert.deepEqual(await bob.locator('.log li').allTextContents().then((all) => all.map((t) => t.replace(/^[\d:]+/, ''))),
    ['The game began', 'The hunters set off', 'The runners won'], 'the log of the second round is not its own');
  // The line down the page goes through the marks, and what opens the list is as wide as the list.
  const [row, list, off] = await bob.evaluate(() => {
    const [li, mark] = ['.log li', '.log li i'].map((it) => document.querySelector(it));
    const { left, width } = mark.getBoundingClientRect();
    const line = getComputedStyle(li, '::before');
    return [...['.results .menu-row', '.log'].map((it) => document.querySelector(it).getBoundingClientRect().toJSON()), li.getBoundingClientRect().left + parseFloat(line.left) + parseFloat(line.width) / 2 - left - width / 2];
  });
  assert.ok(Math.abs(off) < 1, `the marks are ${off} px beside their line`);
  assert.deepEqual([row.left, row.right], [list.left, list.right]);
  // The second round ran for less time than the best Bob's phone knew of, and the first for more.
  assert.equal(await bob.locator('.best').count(), 0, 'something was called a best that was not');

  // Somebody who comes now gets no replay, but the map does show where they will play.
  const late = await phone('late', { at: metres(0, 100) });
  let answer;
  await late.route('**/api/games/*', (route) => void (answer = () => route.continue()));
  await late.goto(`${SITE}/${code}`);
  const top = async () => (await late.locator('.joining').boundingBox()).y;
  await late.getByText('You are joining').waitFor();
  while (!answer) await late.waitForTimeout(50);
  const before = await top();
  answer();
  await late.getByText('It is over. Join for the next one.').waitFor();
  assert.equal(await top(), before, 'the code jumped when the answer came');
  await late.getByLabel('Your name').fill('Late');
  await late.press('Join game');
  await late.locator('.latecomer').waitFor();
  await late.waitForTimeout(1500);
  // Only the map. The button for messages is magenta too.
  const seen = await late.screenshot({ path: `${SHOTS}/latecomer.png`, clip: { x: 0, y: 0, width: 390, height: await late.locator('.verdict').evaluate((e) => e.getBoundingClientRect().top) } });
  const magenta = await late.evaluate(async (png) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height);
    return data.filter((red, i) => i % 4 === 0 && red === 0xc4 && data[i + 1] === 0 && data[i + 2] === 0x7a).length;
  }, seen.toString('base64'));
  assert.ok(magenta > 500, `a latecomer was shown a map without the zone: ${magenta}`);
  await late.press('Leave');

  // They set off together, so whoever is far from there is shown the way back, until they have been.
  assert.equal(await ada.locator('.way-back').count(), 0, 'somebody who never left was shown the way back');
  await bob.stand(330, 10);
  await bob.press(/^Back to the start, 3\d\d m, west$/);
  await bob.locator('.pip-start b').waitFor();
  assert.equal(await bob.locator('.pip-hunter').count(), 0, 'the replay was still on the map');
  await bob.waitForTimeout(1200);
  await bob.screenshot({ path: `${SHOTS}/way-back.png` });
  await bob.stand(20, 10);
  await bob.getByText('You are back at the start').waitFor();
  await bob.locator('.way-back').waitFor({ state: 'detached' });
  await bob.locator('.pip-start').waitFor({ state: 'detached' });

  // Both rounds count, and seeing the results again does not count one twice.
  await ada.reload();
  await ada.getByRole('heading', { name: 'After 2 rounds' }).waitFor();
  await ada.press('Leave');
  await ada.press('Past games 2 played');
  assert.deepEqual(await ada.locator('.record div').allTextContents(), ['Games2']);
  assert.equal(await ada.locator('.past-list li').count(), 2);
  await ada.screenshot({ path: `${SHOTS}/past-games.png` });
  // The first round is the second in the list. It has what happened to both of them, but only her own route.
  await ada.locator('.past-list button').nth(1).click();
  await ada.getByRole('heading', { name: 'Runners won' }).waitFor();
  await ada.getByRole('button', { name: 'Play route' }).click();
  await ada.waitForFunction(() => Number(document.querySelector('.past-playback input')?.value) > 0);
  await ada.getByRole('button', { name: 'Pause route' }).click();
  const happened = await ada.locator('.log li').allTextContents();
  for (const [what, times] of [['Bob asked for help', 1], ['The game went on', 1], ['The runners won', 1]]) {
    assert.equal(happened.filter((t) => t.endsWith(what)).length, times, `${what}: ${happened.join('; ')}`);
  }
  const kept = await ada.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('skiddadle.history.')).map(([, v]) => Object.keys(JSON.parse(v)).join()));
  assert.equal(kept.length, 2);
  assert.ok(kept.every((k) => k === 'id,practice,startedAt,endedAt,winner,me,zone,place,players,teams,log,route'), `more was kept than it should be: ${kept[0]}`);
  await ada.screenshot({ path: `${SHOTS}/past-game.png` });
  // One tap, and a slip of the thumb can be taken back.
  const games = ada.locator('.past-list li');
  const listed = (n) => ada.waitForFunction((n) => document.querySelectorAll('.past-list li').length === n, n);
  await ada.press('Remove this game');
  await games.first().waitFor();
  await listed(1);
  await ada.getByRole('button', { name: 'Undo: The game is removed' }).waitFor();
  await ada.waitForTimeout(500);
  await ada.screenshot({ path: `${SHOTS}/undo.png` });
  await ada.press('Undo: The game is removed');
  await listed(2);
  await games.nth(1).getByRole('button').click();
  await ada.getByRole('heading', { name: 'Runners won' }).waitFor();
  await ada.press('Remove this game');
  await listed(1);
  await ada.press('Clear past games');
  await ada.locator('.record').waitFor({ state: 'detached' });
  await ada.getByRole('button', { name: /^Past games/ }).waitFor({ state: 'detached' });
  await ada.press('Undo: Your past games are cleared');
  await ada.press('Past games 2 played');
  await listed(1);
  await ada.press('Clear past games');
  await ada.getByRole('button', { name: /^Past games/ }).waitFor({ state: 'detached' });
  await ada.press('Start a game');
  await ada.locator('.big-code').waitFor();
  await ada.getByRole('button', { name: /^Same as last time/ }).waitFor();
  await ada.screenshot({ path: `${SHOTS}/last-time.png` });
  await ada.press(/^Same as last time/);
  await ada.getByText(/^Zone set/).waitFor();

  // Its zone is also in the list for drawing one, where it can be given a name that both then use.
  await ada.press('Leave game');
  await ada.locator('.sheet').getByRole('button', { name: 'Leave game' }).click();
  await ada.press('Start a game');
  await ada.locator('.big-code').waitFor();
  await ada.press('Draw the zone');
  await ada.press('Your zones');
  assert.equal(await ada.locator('.your-zones li').count(), 1, 'a zone played three times is listed once');
  await ada.press(/^600 m circle/);
  await ada.locator('.your-zones').waitFor({ state: 'detached' });
  await ada.press('Your zones');
  await ada.press('Rename or remove 600 m circle');
  await ada.getByLabel('Name', { exact: true }).fill('By the lake');
  await ada.screenshot({ path: `${SHOTS}/zone-name.png` });
  await ada.press('Save the name');
  await ada.getByRole('button', { name: /^By the lake 600 m wide, 1 area off limits, right here/ }).waitFor();
  await ada.screenshot({ path: `${SHOTS}/zones.png` });
  // Removing it takes one tap, and so does having it back, name and all.
  await ada.press('Rename or remove By the lake');
  await ada.press('Remove this zone');
  await ada.getByRole('button', { name: 'Undo: By the lake is removed' }).waitFor();
  await ada.locator('.your-zones').waitFor({ state: 'detached' });
  await ada.press('Undo: By the lake is removed');
  await ada.press('Your zones');
  await ada.getByRole('button', { name: /^By the lake 600 m wide, 1 area off limits, right here/ }).waitFor();
  // Back closes the list, and only then the drawing.
  await ada.goBack();
  await ada.locator('.your-zones').waitFor({ state: 'detached' });
  await ada.getByText('Use this zone').waitFor();
  await ada.goBack();
  await ada.getByRole('button', { name: /^Same as last time By the lake, / }).waitFor();
  await ada.press('Draw the zone');
  await ada.locator('.slider input').fill('900');
  await ada.press('Your zones');
  await ada.press(/^By the lake/);
  await ada.press('Use this zone');
  await ada.getByText('Zone set, 600 m wide').waitFor();
  await ada.getByText('1 area off limits', { exact: false }).waitFor();
}

/** Two phones: a hunter with only a compass to go by, and a runner who has two objectives to reach. */
async function compass() {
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

/** Three phones: a runner is caught, and a friend sets them free with the hunter standing right there. */
async function vip() {
  const ada = await phone('vip-ada');
  const bob = await phone('vip-bob', { at: metres(150, 0) });
  const cat = await phone('vip-cat', { at: metres(-150, 0), colorScheme: 'dark' });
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
  // Like Rescue, it needs caught runners to stay out of the hunt. The two can be on together, and the last one off puts that back.
  const mode = (name) => ada.getByRole('button', { name }), join = ada.getByRole('switch', { name: /^Caught runners become hunters/ });
  const on = async () => [await mode(/^VIP/).getAttribute('aria-pressed') === 'true', await mode(/^Rescue/).getAttribute('aria-pressed') === 'true', await join.isChecked()];
  assert.deepEqual(await on(), [false, false, true]);
  await mode(/^VIP/).click();
  assert.deepEqual(await on(), [true, false, false]);
  await mode(/^Rescue/).click();
  assert.deepEqual(await on(), [true, true, false]);
  await mode(/^VIP/).click();
  assert.deepEqual(await on(), [false, true, false]);
  await mode(/^Rescue/).click();
  assert.deepEqual(await on(), [false, false, true]);
  // The host reads what comes of being caught where the guests do, and not only under More rules.
  await ada.locator('.now').getByText('Caught runners become hunters.').waitFor();
  await mode(/^VIP/).click();
  await bob.getByText(/^One runner is the VIP/).waitFor();
  await ada.locator('.now').getByText(/If the hunters catch that one, they win\. Caught runners sit out\.$/).waitFor();
  // Teams have no VIP. The button stays where it was and says so, and it is back when the teams are gone.
  await ada.press('Make teams');
  await bob.getByText(/^One runner is the VIP/).waitFor({ state: 'detached' });
  assert.ok(await ada.getByRole('button', { name: 'VIP Not with teams', pressed: false }).isDisabled());
  await ada.press('No teams');
  await ada.getByRole('button', { name: 'VIP One runner to protect', pressed: true }).waitFor();
  await bob.getByText(/^One runner is the VIP/).waitFor();
  await mode(/^VIP/).scrollIntoViewIfNeeded();
  await ada.screenshot({ path: `${SHOTS}/vip-lobby.png` });
  await ada.press('Start the game');
  // From now on, because it goes again after a few seconds, and the pictures take a while on a busy computer.
  const hunt = ada.getByText('The hunt is on').first().waitFor({ timeout: 60_000 });
  hunt.catch(() => {});

  // All at once, because it is only there for a few seconds.
  const [[, adaTold], [bobIs, bobTold], [, catTold]] = await Promise.all([ada, bob, cat].map((page) =>
    page.locator('.reveal').evaluate((it) => [it.querySelector('b').textContent, it.textContent])));
  const isBob = bobIs === 'VIP';
  const [star, friend, name, other] = isBob ? [bob, cat, 'Bob', 'Cat'] : [cat, bob, 'Cat', 'Bob'];
  const [starTold, friendTold] = isBob ? [bobTold, catTold] : [catTold, bobTold];
  assert.ok(starTold.includes('If they catch you the hunters win'), starTold);
  assert.ok(friendTold.includes(`${name} is the VIP. If they are caught, the hunters win.`), friendTold);
  assert.ok(adaTold.includes('One of them is the VIP. Catch that one and you win at once.'), adaTold);
  await star.waitForTimeout(500);
  await Promise.all([[ada, 'hunter'], [star, 'star'], [friend, 'friend']].map(([page, who]) => page.screenshot({ path: `${SHOTS}/vip-reveal-${who}.png` })));
  await Promise.all([ada, bob, cat].map((page) => page.locator('.reveal').waitFor({ state: 'detached' })));
  await hunt;
  assert.equal(await star.locator('.side-chip').textContent(), 'VIP');
  assert.equal(await friend.locator('.side-chip').textContent(), 'Runner');
  await friend.locator('.pip-runner', { hasText: 'VIP' }).locator('b').first().waitFor();
  await friend.screenshot({ path: `${SHOTS}/vip-friend.png` });

  const caught = async (page, east) => {
    await ada.stand(east, 5);
    await page.press('Caught?');
    const tag = await page.locator('.tag-code').textContent();
    await ada.press('Catch a runner');
    await ada.press('Their code');
    for (const digit of tag) await ada.locator('.keypad').getByRole('button', { name: digit, exact: true }).click();
  };
  await caught(friend, isBob ? -150 : 150);
  await ada.getByText(`${other} was caught by you. Not the VIP.`).first().waitFor();
  await ada.screenshot({ path: `${SHOTS}/vip-not.png` });
  const before = told.length;
  assert.ok(told.every((m) => !m.game?.vip && m.e?.kind !== 'vip'), 'the hunter was told who the VIP is');
  assert.ok(before > 5);
  await caught(star, isBob ? 150 : -150);
  await Promise.all([ada, bob, cat].map((page) => page.getByText(new RegExp(`^${name}, the VIP, was caught in `)).first().waitFor()));
  await ada.getByRole('heading', { name: 'Hunters win' }).waitFor();
  for (const page of [ada, bob, cat]) assert.deepEqual(await page.locator('.toast').allTextContents(), [], 'the last news of the game is on top of the result');
  await ada.getByText('VIP. Caught at').waitFor();
  await star.press('Leave');
  await star.getByRole('button', { name: 'Start a game' }).waitFor();
  assert.deepEqual(await star.locator('.toast').allTextContents(), [], 'news of the game followed somebody out of it');
  await ada.waitForTimeout(600);
  await ada.screenshot({ path: `${SHOTS}/vip-results.png` });
}

async function rescue() {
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

/** Three teams of one, one and two: who hunts, who sees whom, when a team is gone, the score, and whose turn is next. */
async function teams() {
  const ada = await phone('teams-ada');
  const bob = await phone('teams-bob', { at: metres(120, 0) });
  const cat = await phone('teams-cat', { at: metres(-120, 0), colorScheme: 'dark' });
  const dan = await phone('teams-dan', { at: metres(0, 120) });
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  for (const [page, name] of [[bob, 'Bob'], [cat, 'Cat'], [dan, 'Dan']]) {
    await page.goto(`${SITE}/${code}`);
    await page.getByLabel('Your name').fill(name);
    await page.press('Join game');
    await page.locator('.waiting-line').waitFor();
  }
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();

  const team = (page, name) => page.getByRole('group', { name, exact: true });
  await ada.press('Make teams');
  await team(bob, 'Green').getByText('Bob (you)').waitFor();
  await team(bob, 'Blue').getByText('Cat').waitFor();
  await ada.press('More: Teams');
  // Whoever came last to the biggest team moves, and nobody else.
  await team(cat, 'Yellow').getByText('Cat (you)').waitFor();
  await team(cat, 'Green').getByText('Dan').waitFor();
  await cat.getByRole('button', { name: /^Yellow, 1 player/ }).click();
  await cat.getByRole('textbox').fill('Badgers');
  await cat.press('Save', { exact: true });
  await team(ada, 'Badgers').waitFor();
  assert.equal(await bob.getByRole('button', { name: /Change the name/ }).count(), 1, 'someone could name a team they are not in');
  await dan.press('Switch to another team');
  await dan.getByRole('dialog').getByRole('button', { name: /^Badgers/ }).click();
  await team(ada, 'Badgers').getByText('Dan').waitFor();
  await ada.press('Move Dan to another team');
  await ada.getByRole('dialog').getByRole('button', { name: /^Green/ }).click();
  await team(dan, 'Green').getByText('Dan (you)').waitFor();
  await ada.screenshot({ path: `${SHOTS}/teams-lobby.png` });
  await ada.press('Write house rules');
  await ada.getByLabel('Everyone can read this').fill('Stay off the road.');
  await ada.press('Save', { exact: true });
  await bob.getByText('Stay off the road.').waitFor();

  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.getByRole('button', { name: /^Rescue/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  assert.equal(await ada.getByText('Caught runners become hunters').count(), 0, 'nobody can hunt their own team');
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  await dan.getByText(/^One team hunts and the others run/).waitFor();
  await ada.press('Start the game');
  await bob.locator('.reveal').getByText(/^You are with Green, up against Blue\./).waitFor();
  await Promise.all([ada, bob, cat, dan].map((p) => p.locator('.reveal').waitFor({ state: 'detached' })));

  await bob.press('Menu');
  await bob.getByRole('dialog').getByText('Stay off the road.').waitFor();
  await bob.waitForTimeout(500);
  await bob.screenshot({ path: `${SHOTS}/house-rules-menu.png` });
  await bob.press('Close');
  // Green has two runners, who see each other. The Badger is on their own.
  await bob.locator('.pip-runner').getByText('Dan').waitFor();
  await dan.locator('.pip-runner').getByText('Bob').waitFor();
  await cat.locator('.pip-hunter b').waitFor();
  assert.equal(await bob.locator('.pip-runner').count(), 1, 'a runner was shown another team');
  await bob.locator('.pip-hunter').first().waitFor({ state: 'attached' });
  const lies = (who) => bob.locator(`.pip-${who}`).first().evaluate((el) => Number(getComputedStyle(el).zIndex) || 0);
  assert.ok(await lies('hunter') > await lies('runner'), 'a hunter can hide behind another runner');
  assert.ok(await lies('me') > await lies('hunter'), 'a hunter can cover your own dot');
  assert.equal(await cat.locator('.pip-runner').count(), 0, 'a runner was shown another team');
  await bob.getByRole('button', { name: 'Hold to talk to your team' }).waitFor();
  await bob.press('Messages');
  await bob.getByRole('button', { name: 'Green', exact: true }).waitFor();
  await bob.screenshot({ path: `${SHOTS}/teams-messages.png` });
  await bob.press('Hunter near me');
  await dan.getByText('Bob: Hunter near me').waitFor();
  assert.equal(await cat.getByText('Bob: Hunter near me').count(), 0, 'another team heard it');

  // Eve comes late, and the host puts them on the side that hunts without leaving the map.
  const eve = await phone('teams-eve', { at: metres(0, 20) });
  await eve.goto(`${SITE}/${code}`);
  await eve.getByText(/^It has just begun|^It began 1 min ago/).waitFor();
  await eve.getByLabel('Your name').fill('Eve');
  await eve.press('Join game');
  await eve.getByText('This game started without you. Ada can give you a side').waitFor();
  await eve.getByText('Stay off the road.').waitFor();
  // The lobby is where the others were asked, and Eve never saw it.
  const saves = eve.getByRole('switch', { name: /^Save full replay/ });
  await saves.click();
  await eve.waitForFunction(() => !document.querySelector('.panel .switch').checked);
  await eve.screenshot({ path: `${SHOTS}/came-late-eve.png` });
  const line = ada.getByRole('group', { name: 'A side for Eve' });
  await line.waitFor();
  assert.equal(await bob.getByText('came late').count(), 0, 'somebody else was asked to give Eve a side');
  await ada.screenshot({ path: `${SHOTS}/came-late.png` });
  await line.getByRole('button', { name: 'Hunter' }).click();
  await eve.locator('.reveal').getByText(/^You are with Blue\./).waitFor();
  assert.equal(await saves.count(), 0, 'somebody with a side was still asked');
  await line.waitFor({ state: 'detached' });
  await ada.locator('.pip-hunter').getByText('Eve').waitFor();
  // Someone who only wants to look is left to that.
  const fay = new WebSocket(`ws://localhost:${PORT}/api/games/${code}/ws`);
  fay.onopen = () => fay.send(JSON.stringify({ t: 'join', name: 'Fay' }));
  await ada.press('Let Fay watch');
  await ada.getByText('Fay came late').waitFor({ state: 'detached' });

  const grab = async (page) => {
    await page.press('Caught?');
    const tag = await page.locator('.tag-code').textContent();
    await ada.press('Catch a runner');
    await ada.press('Their code');
    for (const digit of tag) await ada.locator('.keypad').getByRole('button', { name: digit, exact: true }).click();
  };
  // Nobody is left to set Cat free, but Dan can still help Bob.
  await grab(cat);
  await bob.getByText('Badgers: all caught. 1 team left.').waitFor();
  await cat.locator('.side-chip').getByText('Watching').waitFor();
  await grab(bob);
  await bob.getByRole('heading', { name: 'Stay where you are' }).waitFor();
  await dan.getByRole('button', { name: /^Set Bob free/ }).waitFor();
  await grab(dan);

  await cat.getByRole('heading', { name: 'Hunters win' }).waitFor();
  await cat.getByText('In the lead: Blue, with 3 points').waitFor();
  assert.deepEqual(await cat.locator('.team-table li').evaluateAll((all) => all.map((li) => [li.querySelector('b').textContent, li.querySelector('span').textContent])),
    [['Blue', '3'], ['Green', '2'], ['Badgers', '0']]);
  await cat.getByText(/^Next to hunt: Green\./).waitFor();
  await cat.locator('.team-table').scrollIntoViewIfNeeded();
  await cat.screenshot({ path: `${SHOTS}/teams-results.png` });

  await ada.press('Play again');
  await team(bob, 'Green').getByText('Hunts').waitFor();
  await ada.press('Badgers runs. Let them hunt.');
  await team(bob, 'Badgers').getByText('Hunts').waitFor();
  await team(bob, 'Blue').getByText('2 players · 3 points').waitFor();
  await ada.press('Start the game');
  await cat.locator('.side-chip').getByText('Hunter').waitFor();
  await bob.locator('.side-chip').getByText('Runner').waitFor();
}

/** A catch without a code: the runner says no, the host decides, and then a runner says yes. After that, a round where staying close is enough. */
async function catching() {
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

/** Makes a phone believe that this is the Android app, with a stand-in for Bluetooth. `radio.be` is what it was last told to do. */
const inTheApp = (page, can, use = { allowed: true, restricted: false }, set = { level: 0.8, open: true }) => page.context().addInitScript(({ can, use, set }) => {
  window.set = set;
  const listeners = {};
  const radio = (window.radio = {
    can,
    turn: (change) => listeners.state(Object.assign(radio.can, change)),
    hear: (heard) => listeners.heard({ heard }),
  });
  const does = {
    Witness: {
      state: () => ({ ...radio.can }),
      allow: () => Object.assign(radio.can, { allowed: 'yes' }),
      be: (duty) => void (radio.be = duty),
    },
    Shell: {
      background: () => ({ ...use }),
      allowBackground: () => Object.assign(use, { allowed: true, restricted: false }),
      buzz: () => {},
      volume: () => ({ level: set.level }),
      turnUp: () => ({ level: (set.level = 0.7) }),
      about: () => ({ version: 1e9, shell: '', allowed: false, quiet: false, back: true }),
      links: () => ({ open: set.open }),
      allowLinks: () => ({ open: (set.open = true) }),
    },
    BackgroundGeolocation: { removeWatcher: () => {}, openSettings: () => {} },
    App: {
      toggleBackButtonHandler: ({ enabled }) => void (window.back.button = enabled),
      toggleEdgeGestureHandler: ({ enabled }) => void (window.back.finger = enabled),
      minimizeApp: () => void window.back.left++,
    },
  };
  window.back = { button: true, finger: false, left: 0, go: (phase, progress) => listeners.edgeGesture({ phase, progress, swipeEdge: 'left' }) };
  const headers = Object.entries(does).map(([name, methods]) => ({
    name,
    methods: [...Object.keys(methods).map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }, { name: 'addWatcher' }],
  }));
  window.CapacitorCustomPlatform = { name: 'android' };
  window.Capacitor = {
    PluginHeaders: headers,
    nativePromise: async (plugin, method, options) => does[plugin][method](options),
    nativeCallback: async (plugin, method, options, fn) => {
      if (method === 'addListener') listeners[options.eventName] = fn;
      if (method === 'addWatcher') {
        navigator.geolocation.watchPosition(({ coords: c }) => fn({ latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy, bearing: c.heading }));
      }
      return 'id';
    },
  };
}, { can, use, set });

/** Two phones in the app settle a catch by Bluetooth, although the runner does not answer. */
async function bluetooth() {
  const ada = await phone('bluetooth-ada', { at: metres(0, 0) });
  const bob = await phone('bluetooth-bob', { at: metres(12, 0), colorScheme: 'dark' });
  const cat = await phone('bluetooth-cat', { at: metres(-150, 0) });
  await inTheApp(ada, { allowed: 'ask', on: true, sends: true, listens: true }, { allowed: false, restricted: false });
  await inTheApp(bob, { allowed: 'yes', on: false, sends: true, listens: true }, { allowed: false, restricted: true });
  for (const page of [ada, bob]) await page.route('https://api.github.com/**', (route) => route.abort());
  await ada.goto(SITE);
  // A finger that goes back shows what is behind the sheet, and can still change its mind. On the first screen Android has it.
  const app = (key, is) => ada.waitForFunction(([key, is]) => window.back[key] === is, [key, is]);
  const lowered = () => ada.locator('dialog.sheet').evaluate((it) => Math.round(new DOMMatrix(getComputedStyle(it).transform).m42));
  await app('button', false);
  await app('finger', false);
  await ada.press('More');
  await app('finger', true);
  await ada.evaluate(() => window.back.go('start', 0));
  await ada.evaluate(() => window.back.go('progress', 0.5));
  const half = await lowered();
  assert.ok(half > 20, `the sheet does not follow the finger: ${half}`);
  await ada.screenshot({ path: `${SHOTS}/back-peek.png` });
  await ada.evaluate(() => window.back.go('cancel', 0.5));
  await ada.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('dialog.sheet')).transform).m42 === 0);
  await ada.evaluate(() => window.back.go('progress', 0.9));
  await ada.evaluate(() => window.back.go('commit', 0.9));
  await ada.locator('dialog.sheet').waitFor({ state: 'detached' });
  await app('finger', false);
  assert.equal(await ada.evaluate(() => window.back.left), 0, 'it left the app');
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

  // One question at a time: first where they are, then whether the game may go on in a pocket, and only then Bluetooth.
  const pocket = (page) => page.getByText('Keep playing with the screen off');
  assert.equal(await ada.locator('.witness-line').count(), 0, 'asked about Bluetooth before location');
  assert.equal(await pocket(ada).count(), 0, 'asked about the background before location');
  await ada.press('Turn on location');
  await pocket(ada).waitFor();
  assert.equal(await ada.locator('.witness-line').count(), 0, 'asked two things at once');
  await ada.screenshot({ path: `${SHOTS}/background-ask.png` });
  await ada.press('Allow');
  await pocket(ada).waitFor({ state: 'detached' });
  assert.equal(await ada.getByRole('button', { name: /^Background use/ }).count(), 0, 'still listed although it is allowed');
  await ada.locator('.witness-line').waitFor();
  await ada.screenshot({ path: `${SHOTS}/bluetooth-ask.png` });
  await ada.press(/^Let phones settle catches/);
  await ada.locator('.witness-line').waitFor({ state: 'detached' });
  await bob.press('Turn on location');
  await bob.getByText('Background use is turned off').waitFor();
  await bob.screenshot({ path: `${SHOTS}/background-off.png` });
  await bob.press('Not now');
  await bob.getByText('Bluetooth is off').waitFor();
  await bob.getByRole('button', { name: /^Background use Off/ }).waitFor();
  await bob.screenshot({ path: `${SHOTS}/bluetooth-off.png` });
  await bob.evaluate(() => window.radio.turn({ on: true }));
  await bob.locator('.witness-line').waitFor({ state: 'detached' });
  // A web page cannot find out how far up the volume is, so Cat is asked, and then nothing more.
  await cat.getByText('Turn your sound on').waitFor();
  await cat.press('Not now');
  await cat.locator('.location-card').waitFor({ state: 'detached' });
  assert.equal(await cat.locator('.witness-line').count(), 0, 'the website was asked for something it cannot do');

  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  await ada.press('Start the game');
  await ada.locator('.side-chip.side-hunter').waitFor();
  await ada.waitForFunction(() => window.radio.be?.beacon);
  await bob.waitForFunction(() => window.radio.be?.listen.length);
  const sent = await ada.evaluate(() => window.radio.be);
  const listens = await bob.evaluate(() => window.radio.be);
  assert.deepEqual(sent, { beacon: listens.listen[0], listen: [], hard: false });
  assert.deepEqual(listens, { beacon: null, listen: [sent.beacon], hard: false }, 'a runner can be found by Bluetooth');

  await bob.locator('.reveal').waitFor({ state: 'detached' });
  await ada.locator('.reveal').waitFor({ state: 'detached' });
  // Thought again, in the middle of the game.
  await bob.press('Menu');
  await bob.press(/^Background use/);
  await bob.getByRole('button', { name: /^Background use/ }).waitFor({ state: 'detached' });
  await bob.press('Close');
  await ada.press('Catch a runner');
  await ada.press('Bob', { exact: true });
  await bob.getByRole('heading', { name: 'Did Ada catch you?' }).waitFor();
  await bob.waitForFunction(() => window.radio.be.hard);
  // Somewhere near is no proof.
  const hear = (dbm) => bob.evaluate(([beacon, dbm]) => window.radio.hear([[beacon, dbm]]), [sent.beacon, dbm]);
  await hear(-80);
  await bob.waitForTimeout(2500);
  assert.equal(await bob.locator('.side-chip.side-runner').count(), 1, 'caught by a hunter who was only near');
  await hear(-55);
  await cat.getByText('Bob was caught by Ada').waitFor();
  await bob.waitForFunction(() => !window.radio.be.listen.length);
}

/** Three phones in the lobby of a game in a house, where nobody lets a page know where they are. `places` stays empty, because nobody is asked. */
async function house(name) {
  const ada = await phone(`${name}-ada`, { permissions: [] });
  const bob = await phone(`${name}-bob`, { permissions: [], viewport: { width: 320, height: 568 } });
  const cat = await phone(`${name}-cat`, { permissions: [], viewport: { width: 844, height: 390 }, colorScheme: 'dark' });
  const places = [];
  for (const page of [ada, bob, cat]) {
    page.on('websocket', (ws) => ws.on('framesent', ({ payload }) => typeof payload === 'string' && /"t":"(loc|trail)"/.test(payload) && places.push(payload)));
  }
  const gather = async () => {
    await ada.goto(SITE);
    await ada.press('Start a game');
    await ada.getByLabel('Your name').fill('Ada');
    await ada.press('Make the game');
    await ada.locator('.big-code').waitFor();
    const code = new URL(ada.url()).pathname.slice(1);
    await ada.locator('.map canvas').waitFor();
    await ada.press('Indoors');
    await ada.getByText('Ways to play').waitFor();
    assert.equal(await ada.locator('.map').count(), 0, 'there is a map in a house');
    await ada.getByText('You need at least 2 players.').waitFor();
    for (const [page, name] of [[bob, 'Bob'], [cat, 'Cat']]) {
      await page.goto(`${SITE}/${code}`);
      await page.getByLabel('Your name').fill(name);
      await page.press('Join game');
      await page.locator('.waiting-line').waitFor();
      assert.equal(await page.getByText('Turn on your location').count(), 0, 'asked for a location that nobody needs');
    }
  };
  const end = async () => {
    await ada.press('Menu');
    await ada.press('End game');
    await ada.press('End it for everyone');
  };
  return { ada, bob, cat, all: [ada, bob, cat], places, gather, end };
}

/** Freeze tag in a house: the phones squeak, Bluetooth says how near, and a friend's code sets the frozen free. */
async function indoors() {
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
  await Promise.all([bob.getByText('Quack!').waitFor({ timeout: 30_000 }), ada.getByText('Listen!').waitFor({ timeout: 30_000 }), ada.getByText('One phone kept quiet').waitFor({ timeout: 30_000 })]);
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

/** Tag in a house: the turn goes from hand to hand, and by itself when nobody is tagged for a minute. Then out again, to the map. */
async function tag() {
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

/** A screen that breaks mid-game brings itself back once, then stops and offers a way in. */
async function recovery() {
  const page = await phone('recovery');
  await page.goto(SITE);
  await page.press('Play against bots');
  await page.getByText(/^Zone set/).waitFor();
  await page.press('Start the game');
  await page.locator('.side-chip').waitFor();
  // Every screen formats its clocks with this, so breaking it breaks the screen.
  const sabotage = () => page.evaluate(() => {
    String.prototype.padStart = () => { throw new Error('sabotage'); };
  });
  let loads = 0;
  page.on('load', () => loads++);
  await sabotage();
  await page.waitForEvent('load');
  await page.locator('.side-chip').waitFor();
  assert.equal(loads, 1);
  await sabotage();
  await page.getByRole('heading', { name: 'Something went wrong' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/recovery.png` });
  await page.press('Get back in');
  await page.locator('.side-chip').waitFor();

  // A phone in Lockdown Mode cannot draw a map. It says so, at the start and to someone who is in a game.
  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : getContext.call(this, kind, ...rest); };
  });
  await page.reload();
  await page.getByRole('heading', { name: 'No map in this browser' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Something went wrong' }).count(), 0);
  await page.press('Leave game');
  await page.locator('.home').waitFor();
  await page.getByRole('heading', { name: 'No map in this browser' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^(Start a game|Play against bots)$/ }).count(), 0, 'it starts a game that cannot be played');
  await page.screenshot({ path: `${SHOTS}/no-map.png` });
  // In a house nobody needs one.
  await page.press('Play indoors');
  const name = page.getByLabel('Your name');
  await name.or(page.getByText('Ways to play')).first().waitFor();
  if (await name.count()) {
    await name.fill('Ada');
    await page.press('Make the game');
  }
  await page.getByText('Ways to play').waitFor();
  await page.getByText('This browser has no map, so you can only play indoors.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Outdoors' }).count(), 0);
  // Somebody else can come in by the link.
  const { pathname } = new URL(page.url());
  const other = await phone('recovery-other', { permissions: [] });
  await other.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : getContext.call(this, kind, ...rest); };
  });
  await other.goto(`${SITE}${pathname}`);
  await other.getByLabel('Your name').fill('Bob');
  await other.press('Join game');
  await other.locator('.waiting-line').waitFor();
}

/** One phone against bots, until the first supply drop has landed. */
async function practice() {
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

/**
 * Tells the replay of this phone's next game differently, so that everyone's place is known. The zone halves at 40%.
 * The third player goes outside it for a while, and is right beside the second one from 95%.
 */
async function retell(page) {
  let game;
  await page.routeWebSocket(/\/api\//, (ws) => {
    ws.connectToServer().onMessage((message) => {
      const m = typeof message === 'string' && message.startsWith('{') ? JSON.parse(message) : null;
      if (m?.t === 'state') game = m.game;
      if (m?.t !== 'replay') return ws.send(message);
      const { plan, tracks } = m.replay;
      const { c, r } = plan.circles[0];
      const when = (part) => game.startedAt + (game.endedAt - game.startedAt) * part;
      const spot = (part, east) => [when(part), c.lat, c.lng + (r * east) / (111_320 * Math.cos((c.lat * Math.PI) / 180))];
      plan.circles = [{ c, r }, { c, r: r / 2 }];
      plan.windows = [{ reveal: when(0), start: when(0.2), end: when(0.4) }];
      const [first, second, third, ...rest] = Object.keys(tracks);
      tracks[first] = [spot(0, -0.2), spot(1, -0.2)];
      tracks[second] = [spot(0, 0.2), spot(1, 0.2)];
      tracks[third] = [spot(0, 0), spot(0.75, 0), spot(0.751, 0.9), spot(0.85, 0.9), spot(0.851, 0), spot(0.95, 0), spot(0.951, 0.2), spot(1, 0.2)];
      for (const id of rest) tracks[id] = [];
      ws.send(JSON.stringify(m));
    });
  });
}

/** Remembers what a phone does with sound: which frames reach it, how loud it plays them, and whether its microphone is on. */
async function ears(page) {
  const got = [];
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => void got.push(payload)));
  await page.addInitScript(() => {
    window.tracks = [];
    const media = navigator.mediaDevices;
    const open = media.getUserMedia.bind(media);
    media.getUserMedia = async (wanted) => {
      const stream = await open(wanted);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
    window.loudest = window.heard = 0;
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...when) {
      // Frames of speech, and not the clicks around them.
      if (this.context.state === 'running' && this.buffer.duration > 0.15) {
        const samples = this.buffer.getChannelData(0);
        const loud = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
        window.loudest = Math.max(window.loudest, loud);
        if (loud > 0.01) window.heard++;
      }
      return start.apply(this, when);
    };
  });
  return Object.assign(page, {
    /** Frames of somebody's voice since the last time this was asked. */
    voices: () => got.splice(0).filter((m) => typeof m !== 'string').length,
    /** Not just that a voice came, but that it was played, and was more than silence. Long enough for a word. */
    hears: async () => {
      await page.evaluate(() => void (window.heard = 0));
      await page.waitForFunction(() => window.heard >= 3);
    },
    quiet: () => page.waitForFunction(() => !document.querySelector('.on-air')),
    micOn: () => page.evaluate(() => window.tracks.some((t) => t.readyState === 'live')),
    /** Puts a finger on a talk button and leaves it there. */
    talk: async (label, heard) => {
      await page.getByRole('button', { name: label }).hover();
      await page.mouse.down();
      await page.getByRole('button', { name: heard, pressed: true }).waitFor();
    },
  });
}

/** A hunter who is the host, two runners, and someone who only has the code: who hears, who reads, and who may talk to everyone. */
async function talk() {
  const ada = await ears(await phone('talk-ada'));
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  const code = new URL(ada.url()).pathname.slice(1);
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await ada.getByText(/^Zone set/).waitFor();
  const [bob, cat] = await Promise.all([['Bob', metres(60, 60)], ['Cat', metres(-60, 40)]].map(async ([name, at]) => {
    const page = await ears(await phone(`talk-${name.toLowerCase()}`, { at }));
    // From the first screen, so that there is somewhere to go back to.
    await page.goto(SITE);
    await page.press('Join a game');
    await page.getByLabel('Game code').fill(code);
    await page.getByLabel('Your name').fill(name);
    await page.press('Join', { exact: true });
    await page.locator('.waiting-line').waitFor();
    return page;
  }));
  // They try to join in without joining.
  const overheard = [];
  const stranger = new WebSocket(`ws://localhost:${PORT}/api/games/${code}/ws`);
  stranger.binaryType = 'arraybuffer';
  stranger.onmessage = ({ data }) => void overheard.push(data);
  await new Promise((done, fail) => Object.assign(stranger, { onopen: done, onerror: fail }));
  for (const to of ['team', 'all']) stranger.send(JSON.stringify({ t: 'talk', to, on: true }));
  stranger.send(new Uint8Array(1284));
  stranger.send(JSON.stringify({ t: 'text', to: 'all', text: 'Let me in' }));

  // Before a game there are no sides, so there is only everyone.
  await ada.press('Talk to everyone');
  await ada.getByLabel('Write to everyone').fill('Meet at the bandstand after');
  const [sheet] = await ada.still('dialog[open]');
  assert.deepEqual([sheet.top > 0, sheet.bottom], [true, 844], 'the sheet is not at the bottom of the screen');
  // Marking the words with a mouse, and letting go outside the sheet, leaves them where they are. A press outside closes it.
  await ada.getByLabel('Write to everyone').hover();
  await ada.mouse.down();
  await ada.mouse.move(20, sheet.top / 2, { steps: 4 });
  await ada.mouse.up();
  assert.equal(await ada.getByLabel('Write to everyone').inputValue(), 'Meet at the bandstand after');
  await ada.press('Send');
  await ada.getByRole('log').getByText('Meet at the bandstand after').waitFor();
  await ada.mouse.click(20, sheet.top / 2);
  await ada.getByRole('dialog').waitFor({ state: 'detached' });
  for (const page of [bob, cat]) await page.getByText('Ada to everyone: Meet at the bandstand after').first().waitFor();

  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.press('Start the game');
  await ada.locator('.side-chip.side-hunter').waitFor();
  for (const page of [bob, cat]) {
    await page.locator('.side-chip.side-runner').waitFor();
    await page.locator('.reveal').waitFor({ state: 'detached' });
  }

  // Bob talks to Cat. Not one frame of it goes to the hunter.
  assert.deepEqual(await bob.evaluate(() => window.tracks), [], 'the microphone was opened before anyone pressed to talk');
  for (const page of [ada, bob, cat]) page.voices();
  model.words = ' I am behind the old oak. ';
  await bob.talk('Hold to talk to runners', 'Runners can hear you');
  await cat.hears();
  await cat.locator('.on-air').getByText('Bob').waitFor();
  await cat.screenshot({ path: `${SHOTS}/hearing.png` });
  await bob.screenshot({ path: `${SHOTS}/talking.png` });
  // His finger slips off the button, and he is still talking.
  await bob.mouse.move(200, 300);
  await cat.hears();
  await bob.mouse.up();
  await cat.quiet();
  assert.ok(cat.voices() > 5, 'most of what Bob said did not get to Cat');
  assert.equal(ada.voices(), 0, 'the hunter was sent a runner\u2019s voice');
  assert.equal(bob.voices(), 0, 'Bob was sent his own voice');
  assert.equal(await ada.getByRole('button', { name: /^Hold to talk/ }).count(), 0, 'a hunter with no other hunters has a button to talk to them');
  // The same goes for the words, which come by themselves.
  await cat.locator('.toast.said.body', { hasText: /^BobI am behind the old oak\.$/ }).waitFor();
  await bob.locator('.toast.said.small', { hasText: /^YouI am behind the old oak\.$/ }).waitFor();
  await cat.getByRole('status').getByText('Bob: I am behind the old oak.').waitFor();
  assert.equal(await ada.getByText('old oak').count(), 0, 'the hunter can read what a runner said');
  assert.equal(await cat.getByRole('button', { name: 'Messages, 1 new' }).count(), 1, 'what Cat has heard counts as a new message');
  const [first] = model.sent;
  assert.equal(first.model, '@cf/openai/whisper-large-v3-turbo');
  assert.equal(Buffer.from(first.audio, 'base64').toString('latin1', 0, 4), 'RIFF', 'the model was not sent a sound file');
  await bob.waitForFunction(() => window.tracks.every((t) => t.readyState === 'ended'), null, { timeout: 6000 });

  // Going back, with a finger still on the button, ends the talk and nothing else. The model fails, and nobody notices.
  model.words = null;
  await bob.talk('Hold to talk to runners', 'Runners can hear you');
  await cat.hears();
  await bob.evaluate(() => history.back());
  await bob.getByRole('button', { name: 'Hold to talk to runners', pressed: false }).waitFor();
  assert.equal(await bob.micOn(), false, 'going back left the microphone on');
  assert.equal(await bob.getByRole('dialog').count(), 0, 'going back opened the menu as well');
  await cat.quiet();
  await bob.mouse.up();

  // A message each way.
  await bob.press(/^Messages/);
  await bob.getByLabel('Write to runners').fill('Behind the boat house');
  await bob.press('Send');
  await cat.getByText('Bob: Behind the boat house').first().waitFor();
  await cat.press(/^Messages/);
  await cat.getByLabel('Write to runners').fill('On my way');
  await cat.press('Send');
  await bob.getByRole('log').getByText('On my way').waitFor();
  await bob.screenshot({ path: `${SHOTS}/messages.png` });
  // What was said is there as well, marked as said, and a long talk grows where it is.
  const oak = cat.getByRole('listitem').filter({ hasText: 'old oak' });
  await oak.locator('.icon').waitFor();
  assert.equal(await cat.getByRole('listitem').filter({ hasText: 'On my way' }).locator('.icon').count(), 0, 'a written message is marked as said');
  assert.equal(await oak.count(), 1);
  model.words = 'Two of them went past the bandstand,';
  await bob.press('Close');
  await bob.talk('Hold to talk to runners', 'Runners can hear you');
  const long = cat.getByRole('listitem').filter({ hasText: 'Two of them' });
  await long.waitFor();
  assert.equal(await bob.getByRole('button', { name: 'Runners can hear you', pressed: true }).count(), 1, 'there were no words until the talk was over');
  model.words = 'and one is coming your way.';
  await cat.hears();
  await bob.mouse.up();
  await long.getByText('Two of them went past the bandstand, and one is coming your way.').waitFor();
  assert.equal(await long.count(), 1, 'one talk became more than one line');
  assert.equal(await cat.locator('.toast.said').count(), 0, 'the words are on the screen twice');
  await cat.screenshot({ path: `${SHOTS}/said.png` });
  await bob.press(/^Messages/);
  // What the runners wrote never shows under everyone.
  await cat.press(/^Everyone/);
  await cat.getByRole('log').getByText('Meet at the bandstand after').waitFor();
  assert.equal(await cat.getByRole('log').count(), 1, 'messages were left behind from the other tab');
  assert.equal(await cat.getByText('Behind the boat house').count() - await cat.locator('.toast').getByText('Behind the boat house').count(), 0, 'a team message shows under everyone');
  assert.equal(await cat.getByLabel(/^Write to/).count(), 0, 'Cat can write to everyone without asking');
  await cat.press('Close');
  await ada.press(/^Messages/);
  await ada.getByRole('log').getByText('Meet at the bandstand after').waitFor();
  assert.equal(await ada.getByText(/boat house|On my way|old oak|Two of them/).count(), 0, 'the hunter can read what the runners wrote or said');
  await ada.press('Close');

  // Bob asks for everyone. Ada lets him, and both sides hear him, until she takes it back in the middle of a word.
  await bob.press(/^Everyone/);
  await bob.press('Ask to talk to everyone');
  await bob.getByText('Asked.').waitFor();
  await ada.getByRole('group', { name: 'Bob wants to talk to everyone' }).waitFor();
  await ada.screenshot({ path: `${SHOTS}/asked.png` });
  await ada.press('Allow', { exact: true });
  for (const page of [ada, bob, cat]) page.voices();
  model.words = 'The hunt is off, come back';
  await bob.talk('Hold to talk to everyone', 'Everyone can hear you');
  await Promise.all([ada.hears(), cat.hears()]);
  await ada.locator('.on-air.all').getByText('to everyone').waitFor();
  await ada.press(/^Messages/);
  await ada.press('Take it back');
  await bob.press('Ask to talk to everyone', { trial: true });
  assert.equal(await bob.micOn(), false, 'the microphone stayed on after the host took it back');
  await bob.mouse.up();
  await Promise.all([ada, cat].map((page) => page.quiet()));
  await ada.getByRole('log').getByText('The hunt is off, come back').waitFor();
  await cat.locator('.toast.said', { hasText: 'Bob to everyoneThe hunt is off, come back' }).waitFor();
  await ada.press('Close');

  // With the radio off nothing comes out loud, and Cat can still see who is talking, and read it.
  await cat.press('Radio on');
  await bob.press('Close');
  await cat.evaluate(() => void (window.loudest = 0));
  model.words = 'Stay down, she is right behind you';
  await bob.talk('Hold to talk to runners', 'Runners can hear you');
  await cat.locator('.on-air').getByText('Bob').waitFor();
  await cat.waitForTimeout(700);
  await bob.mouse.up();
  await cat.locator('.toast.said.big', { hasText: 'BobStay down, she is right behind you' }).waitFor();
  await cat.screenshot({ path: `${SHOTS}/radio-off.png` });
  await cat.getByRole('button', { name: /^Messages, \d new$/ }).waitFor();
  assert.equal(await cat.evaluate(() => window.loudest), 0, 'a voice came out with the radio off');
  assert.equal(await ada.getByText('Stay down').count(), 0, 'the hunter can read what a runner said');

  // What she missed still counts with the radio on again. With only the game's own sound off she hears Bob, and the words are big.
  await cat.press('Radio off');
  await cat.getByRole('button', { name: /^Messages, \d new$/ }).waitFor();
  await cat.press('Menu');
  await cat.press('Sound on');
  await cat.press('Close');
  model.words = 'Now run for the gate';
  await bob.talk('Hold to talk to runners', 'Runners can hear you');
  await cat.hears();
  await bob.mouse.up();
  await cat.locator('.toast.said.big', { hasText: 'BobNow run for the gate' }).waitFor();

  // On a phone on its side the words go beside the menu, and not on top of the button for help.
  await cat.setViewportSize({ width: 844, height: 390 });
  await cat.press('Menu');
  model.words = 'They have split up';
  await bob.talk('Hold to talk to runners', 'Runners can hear you');
  await cat.hears();
  await bob.mouse.up();
  const split = cat.locator('dialog .toast.said', { hasText: 'BobThey have split up' });
  await split.waitFor();
  await cat.screenshot({ path: `${SHOTS}/menu-side.png` });
  const [menu, said] = await Promise.all([cat.locator('dialog .sheet-body'), split].map((it) => it.evaluate((e) => e.getBoundingClientRect().toJSON())));
  assert.ok(said.left >= menu.right && said.right <= 844, 'what somebody says is on top of the menu');

  assert.equal(overheard.filter((m) => typeof m !== 'string').length, 0, 'someone who only has the code was sent a voice');
  assert.doesNotMatch(overheard.join('\n'), /bandstand|boat house|On my way|old oak|hunt is off|"t":"(talk|lines|said)"/, 'someone who only has the code was sent messages');
  assert.equal(await ada.getByText('Let me in').count(), 0, 'someone who has not joined wrote to everyone');
  stranger.close();
}

/** The smallest phone we support, and a laptop: nothing may spill sideways. */
async function layouts() {
  for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 800 }]) {
    const page = await phone(`layout-${viewport.width}`, { viewport, isMobile: false, hasTouch: viewport.width < 900 });
    const fits = async (where) => {
      const spill = await page.evaluate(() => {
        const wide = [...document.querySelectorAll('button, input, h1, h2, p, output')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && !e.closest('.targets, .map, .wordmark, .reel') && (r.left < -1 || r.right > innerWidth + 1);
        });
        return wide.map((e) => e.className || e.textContent);
      });
      assert.deepEqual(spill, [], `${where} spills at ${viewport.width}px`);
      // The next card on the first screen is meant to look in from the side. That may not make the page any wider.
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways at ${viewport.width}px`);
    };
    await page.goto(SITE);
    assert.equal(await page.getByRole('button', { name: /^Past games/ }).count(), 0, 'someone new was shown past games');
    await page.evaluate(() => localStorage.setItem('skiddadle.record', JSON.stringify({ games: 104, catches: 212, total: 418_000 })));
    await page.reload();
    await page.getByRole('button', { name: 'Past games 104 played, 212 caught, 418 km' }).waitFor();
    await fits('home');
    assert.ok(await page.evaluate(() => document.querySelector('.home').scrollHeight <= innerHeight), `home has to scroll at ${viewport.width}px`);
    // The card in the middle is to be seen with everyone on it, whatever the styles of other screens call their own parts.
    await page.locator('.reel-now .reel-me').waitFor();
    const seen = await page.evaluate(() => ['', ' .reel-me', ' .reel-first', ' .reel-second'].map((part) => Math.round(document.querySelector(`.reel-now${part}`).getBoundingClientRect().width)));
    assert.ok(seen[0] > 110 && seen.slice(1).every((width) => width > 6), `the first card is missing something at ${viewport.width}px: ${seen}`);
    await page.screenshot({ path: `${SHOTS}/home-${viewport.width}.png` });
    // The next card comes by itself.
    await page.locator('.reel-now .reel-side').first().waitFor();
    // Back closes what is open here too, and does not leave the site.
    await page.press('More');
    await page.press('How to play');
    await page.goBack();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(page.url(), `${SITE}/`, 'Back left the first screen');
    await page.press('Play against bots');
    await page.getByText(/^Zone set/).waitFor();
    await page.getByRole('button', { name: /More rules/ }).click();
    await fits('lobby');
    await page.locator('.zone-card').click();
    await page.getByText('Use this zone').waitFor();
    await fits('zone editor');
    await page.screenshot({ path: `${SHOTS}/editor-${viewport.width}.png` });
    await page.press('Cancel');
    // Left to chance, now and then this would be the hunter.
    await page.getByRole('button', { name: / plays as Random/ }).first().click();
    await page.getByRole('button', { name: / plays as Hunter/ }).first().click();
    await page.getByRole('button', { name: / plays as Runner/ }).first().waitFor();
    await page.press('Start the game');
    await page.locator('.side-chip.side-runner').waitFor();
    await page.locator('.reveal').waitFor({ state: 'detached' });
    await fits('game');
    await page.press('Menu');
    await fits('menu');
    await page.press('Close');
    // The last ten seconds lie on the map as large as can be. They hide neither a player nor the compass.
    const onTop = (what) => page.waitForFunction((what) => {
      const [number, it] = ['.last-seconds b', what].map((one) => document.querySelector(one));
      if (!number || !it) return null;
      const { x, y, width, height } = it.getBoundingClientRect();
      number.style.cssText = 'position: fixed; inset: 0; pointer-events: auto';
      it.style.pointerEvents = 'auto';
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return top === number ? 'the number' : it.contains(top) ? 'it' : `${top?.className}`;
    }, what).then((found) => found.jsonValue());
    assert.equal(await onTop('.pip-me b'), 'it', 'the last seconds hide a player');
    await page.press('Compass');
    assert.equal(await onTop('.compass'), 'it', 'the last seconds hide the compass');
    await page.press('Back to the map');
    await page.screenshot({ path: `${SHOTS}/game-${viewport.width}.png` });
  }

  // The mouse on a button makes it stand out, and never takes away its words. Not against a bot, which can be there first.
  // They play somewhere where it gets dark in 20 minutes.
  const soon = Date.now() + 20 * 60_000;
  const lng = Array.from({ length: 720 }, (_, i) => i / 2 - 180).find((lng) => Math.abs((darkBetween(Date.now(), soon + 3_600_000, { lat: 40, lng }) ?? 0) - soon) < 2 * 60_000);
  const ada = await phone('layout-mouse', { at: { latitude: 40, longitude: lng, accuracy: 6 }, viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  const bob = await phone('layout-hunter', { at: { latitude: 40, longitude: lng + 0.0024, accuracy: 6 } });
  await bob.clock.install();
  await ada.goto(SITE);
  await ada.press('Start a game');
  await ada.getByLabel('Your name').fill('Ada');
  await ada.press('Make the game');
  await ada.locator('.big-code').waitFor();
  await bob.goto(ada.url());
  await bob.getByLabel('Your name').fill('Bob');
  await bob.press('Join game');
  await bob.locator('.waiting-line').waitFor();
  // With a mouse there is a keyboard too, and the buttons say which key does the same.
  await ada.press('Draw the zone');
  await ada.press('Shape');
  const undo = ada.getByRole('button', { name: 'Undo' });
  for (const [x, y] of [[700, 300], [900, 300], [900, 500], [700, 500]]) await ada.mouse.click(x, y);
  const corners = ada.getByRole('img', { name: /^Corner \d/ });
  await corners.nth(3).waitFor();
  assert.ok(await undo.locator('kbd').isVisible(), 'nobody can know about the key');
  await ada.screenshot({ path: `${SHOTS}/keys.png` });
  await ada.keyboard.press('Control+z');
  await corners.nth(3).waitFor({ state: 'detached' });
  assert.equal(await corners.count(), 3);
  await ada.keyboard.press('Escape');
  await ada.locator('.big-code').waitFor();
  await ada.keyboard.press('Escape');
  await ada.locator('.big-code').waitFor();
  await ada.press('Draw the zone');
  await ada.press('Use this zone');
  await Promise.all([ada, bob].map((p) => p.getByText(/^Dark by \d+:\d\d$/).waitFor()));
  await ada.getByRole('button', { name: /^Bob plays as Random/ }).click();
  await ada.getByRole('button', { name: /^Bob plays as Hunter/ }).waitFor();
  await bob.screenshot({ path: `${SHOTS}/lobby-dark.png` });
  // A short game is over before that.
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await Promise.all([ada, bob].map((p) => p.getByText(/^Dark by/).waitFor({ state: 'detached' })));
  // For Bob it is dark by the time they play, and that phone was never told which colours to use.
  await bob.clock.setSystemTime(soon + 10 * 60_000);
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  await ada.press('Start the game');
  await ada.locator('.side-chip.side-runner').waitFor();
  await ada.getByRole('button', { name: 'Caught?' }).click({ timeout: 45_000 });
  const button = ada.getByRole('button', { name: 'Or hold to say you are caught' });
  const looks = () => button.evaluate((it) => {
    const { backgroundColor, backgroundImage, color } = getComputedStyle(it);
    return { on: matchMedia('(hover: hover)').matches, veil: backgroundImage !== 'none', ink: `${color} on ${backgroundColor}` };
  });
  await ada.mouse.move(5, 5);
  const at = await looks();
  await button.hover();
  assert.deepEqual(await looks(), { on: true, veil: true, ink: at.ink }, 'a button under the mouse');
  const colours = (page) => page.evaluate(() => document.documentElement.dataset.theme);
  await bob.waitForFunction(() => document.documentElement.dataset.theme === 'night');
  await bob.screenshot({ path: `${SHOTS}/dark-outside.png` });
  assert.equal(await colours(ada), 'day', 'night colours in daylight');
  await bob.press('Menu');
  await bob.press('Day');
  assert.equal(await colours(bob), 'day', 'nobody can have it bright in the dark');
}

/** An open page moves to a new version by itself, but never in the middle of a game. */
async function updates() {
  const page = await phone('updates');
  await page.clock.install();
  let opened = 0;
  page.on('request', (r) => r.isNavigationRequest() && opened++);
  await page.goto(SITE);
  await page.route('**/version.json', (route) => route.fulfill({ json: { build: 'newer' } }));

  await page.press('Play against bots');
  await page.getByText(/^Zone set/).waitFor();
  await page.press('Start the game');
  await page.locator('.side-chip').waitFor();
  const asked = page.waitForResponse('**/version.json');
  await page.clock.fastForward('06:00');
  await asked;
  await page.clock.fastForward('00:30');
  await page.waitForTimeout(1500);
  assert.equal(opened, 1, 'the page reloaded during a game');

  await page.press('Menu');
  await page.press('Leave game');
  await page.press('Yes, leave');
  await page.getByRole('button', { name: 'Start a game' }).waitFor();
  // Our service worker gives a busy server 3 seconds before it shows the page it kept.
  const moved = page.waitForEvent('load', { timeout: 10_000 });
  await page.clock.fastForward('00:30');
  await moved.catch(() => assert.fail('the page did not move to the new version'));
}

/** A phone in a place with no signal has the map of the whole zone, also when the page is opened again. */
async function signal() {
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

/** A line as poor as in the woods, between one phone and the server. What is under way when it dies gets there once it is back. */
async function poorLine() {
  const line = { url: '', delay: 0, dead: false, onlyLetters: false };
  const gate = createTcp((phone) => {
    const site = connect({ port: PORT, host: 'localhost' });
    let open = false;
    const pass = (from, to) => {
      let last = Promise.resolve();
      const after = (then) => {
        const at = Date.now() + line.delay;
        last = last.then(async () => {
          while (line.dead || (open && line.onlyLetters) || Date.now() < at) await new Promise((done) => setTimeout(done, 20));
          if (!to.destroyed) then();
        });
      };
      from.on('data', (part) => {
        // A line that stays open, and no request with one answer.
        if (from === phone && /^upgrade: websocket/im.test(part.toString('latin1'))) open = true;
        after(() => to.write(part));
      });
      from.on('end', () => after(() => to.end()));
      from.on('error', () => to.destroy());
    };
    pass(phone, site);
    pass(site, phone);
  });
  await new Promise((done) => gate.listen(0, 'localhost', done));
  gate.unref();
  line.url = `http://localhost:${gate.address().port}`;
  return line;
}

/** A game in the woods: what Bob does without signal gets there, and he hears what he missed. */
async function patchy() {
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
  await bob.waitForTimeout(Math.max(0, written + 12_000 - Date.now()));
  const arrives = Promise.all([ada.getByText('Bob needs help').first().waitFor({ timeout: 30_000 }), cat.getByText(/^Bob, 0:\d\d ago: At the old oak$/).waitFor({ timeout: 30_000 })]);
  line.dead = false;
  line.delay = 0;
  await arrives;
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

/** An account, by somebody who does everything that ordinary people do by accident. */
async function account() {
  const name = '<img src=x onerror=alert(1)> Fairweather';
  const password = 'correct horse battery';
  const ann = await phone('ann');
  const alerts = [];
  ann.on('dialog', (it) => { alerts.push(it.message()); void it.dismiss(); });
  await ann.route('https://checkout.sumup.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Pay here</h1>' }));
  const sheet = ann.locator('.account-sheet');
  const go = sheet.locator('.slab.go');
  const open = () => ann.getByRole('button', { name: /^(Accounts & scores|Signed in as)/ }).click();
  await ann.goto(SITE);
  // The signal goes before all of the app is here. It waits, and does not load the page again, which would leave nothing of it.
  await ann.context().setOffline(true);
  await open();
  await sheet.getByRole('button', { name: 'Create account' }).first().click();
  await sheet.getByLabel('Your name').fill(name);
  await ann.waitForTimeout(3000);
  await sheet.getByLabel('Email').fill('Ann@Example.com');
  await sheet.getByLabel('Password').fill(password);
  await sheet.getByRole('checkbox').check();

  // Still no signal, and then on its side and in the dark. Nothing that was typed goes.
  await go.click();
  await sheet.getByRole('alert').getByText('Could not reach the server').waitFor();
  assert.equal(await sheet.locator('[aria-invalid]').count(), 0, 'the password is blamed for the signal');
  await ann.context().setOffline(false);
  await ann.setViewportSize({ width: 844, height: 390 });
  await ann.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await sheet.getByLabel('Email').inputValue(), 'Ann@Example.com');
  await ann.setViewportSize({ width: 390, height: 844 });
  await ann.emulateMedia({ colorScheme: 'light' });

  // Back goes back one step, and the code sent first is no good after the second.
  await go.click();
  await sheet.getByLabel('Email code').waitFor();
  await ann.goBack();
  assert.equal(await sheet.getByLabel('Email').inputValue(), 'Ann@Example.com');
  assert.equal(await sheet.getByLabel('Password').inputValue(), password);
  await go.click();
  await sheet.getByLabel('Email code').waitFor();
  // Off to read the email, and the phone throws the page away. It opens where it was.
  await ann.reload();
  await sheet.getByLabel('Email code').waitFor();
  const sent = out.mails.length;
  await ann.press('Send another code');
  await ann.getByText('A new code is on its way.').first().waitFor();
  assert.equal(out.mails.length, sent + 1);
  const right = out.code('ann@example.com');
  await sheet.getByLabel('Email code').fill(right === '123456' ? '654321' : '123456');
  await go.click();
  await sheet.locator('.code-field input[aria-invalid="true"]').waitFor();
  await sheet.getByLabel('Email code').fill(right);
  await go.click();
  await ann.getByText('Your free game pass is ready.').first().waitFor();

  // Two taps on Buy are one payment, and the signal goes right after it.
  await sheet.getByRole('button', { name: 'Passes' }).click();
  await sheet.getByText('1 game to host').waitFor();
  await sheet.getByRole('checkbox').check();
  await go.dblclick();
  await ann.waitForURL(/checkout\.sumup/);
  assert.equal(out.checkouts.length, 1);
  out.checkouts[0].status = 'PAID';
  await ann.goto(SITE);
  await open();
  await sheet.getByRole('button', { name: 'Passes' }).click();
  await sheet.getByText('2 games to host').waitFor();
  assert.equal(out.checkouts.length, 1);

  // A long name fits, however large the letters, and does nothing but stand there.
  await sheet.getByRole('button', { name: 'You', exact: true }).click();
  await sheet.getByText('Fairweather').waitFor();
  await ann.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  // Once it has come in from the side.
  await sheet.evaluate((it) => Promise.allSettled(it.getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished)));
  assert.deepEqual(await sheet.evaluate((it) => [...it.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.tagName)), []);
  await ann.evaluate(() => void (document.documentElement.style.fontSize = ''));

  // Gone for good, with the password.
  await sheet.getByRole('button', { name: 'Delete account' }).click();
  await sheet.getByText('the 2 games you have left to host').waitFor();
  await sheet.getByLabel('Your password').fill('not the password');
  await ann.press('Delete my account');
  await sheet.getByText('That password is not correct.').waitFor();
  await sheet.getByLabel('Your password').fill(password);
  await ann.press('Delete my account');
  await ann.getByText('Your account is deleted.').first().waitFor();
  await sheet.getByRole('button', { name: 'Create account' }).first().waitFor();
  assert.deepEqual(alerts, []);
  // And the part that did not load in the beginning has done so since.
  await ann.goBack();
  await ann.press('Play against bots');
  await ann.getByText(/^Zone set/).waitFor();
}

/** An indoor game that ends up in an account, without whoever did not want to be in it. Also not the next time. */
async function saved() {
  const ann = await phone('saved-ann', { permissions: [] });
  const bea = await phone('saved-bea', { permissions: [] });
  const sheet = ann.locator('.account-sheet');
  await ann.goto(SITE);
  await ann.getByRole('button', { name: /^Accounts & scores/ }).click();
  await sheet.getByRole('button', { name: 'Create account' }).first().click();
  await sheet.getByLabel('Your name').fill('Ann');
  await sheet.getByLabel('Email').fill('saved@example.com');
  await sheet.getByLabel('Password').fill('correct horse battery');
  await sheet.getByRole('checkbox').check();
  await sheet.locator('.slab.go').click();
  await sheet.getByLabel('Email code').waitFor();
  await sheet.getByLabel('Email code').fill(out.code('saved@example.com'));
  await sheet.locator('.slab.go').click();
  await ann.getByText('Your free game pass is ready.').first().waitFor();

  await ann.goto(SITE);
  // Their name is known, so they go straight in, and not by way of the form for joining somebody else's game.
  await ann.evaluate(() => {
    window.forms = 0;
    new MutationObserver(() => document.querySelector('.home-join') && window.forms++).observe(document.body, { childList: true, subtree: true });
  });
  await ann.press('Start a game');
  await ann.locator('.big-code').waitFor();
  assert.equal(await ann.evaluate(() => window.forms), 0, 'the host was asked to join their own game');
  const code = new URL(ann.url()).pathname.slice(1);
  await ann.press('Indoors');
  await bea.goto(`${SITE}/${code}`);
  await bea.getByLabel('Your name').fill('Bea');
  await bea.press('Join game');
  const saves = bea.getByRole('switch', { name: /^Save this game/ });
  assert.equal(await saves.isChecked(), true);
  await saves.click();
  await ann.getByText(/who keep this on, 1 of 2 here/).waitFor();
  await ann.getByRole('button', { name: /^Ann plays/ }).click();
  await ann.press('Start the game');
  await bea.locator('.reveal').waitFor();
  for (const page of [ann, bea]) await page.locator('.reveal').waitFor({ state: 'detached' });
  await ann.press('Menu');
  await ann.press('End game');
  await ann.press('End it for everyone');
  await ann.getByRole('heading', { name: 'Runners win' }).waitFor();
  await ann.press('Play again');
  await saves.waitFor();
  assert.equal(await saves.isChecked(), false, 'playing again put them back in');

  // The second round is a run of its own.
  await ann.press('Start the game');
  await bea.locator('.reveal').waitFor();
  for (const page of [ann, bea]) await page.locator('.reveal').waitFor({ state: 'detached' });
  await ann.press('Menu');
  await ann.press('End game');
  await ann.press('End it for everyone');
  await ann.getByRole('heading', { name: 'Runners win' }).waitFor();
  await ann.getByText('Saved in your account.').waitFor();
  assert.equal(await bea.getByText('Keep this game').count(), 0, 'somebody who opted out was asked to save it');
  await ann.press('Play again');

  // Bea wants the third one after all, and the host does not wait for the email to come.
  await saves.click();
  await ann.getByText(/who keep this on, 2 of 2 here/).waitFor();
  await ann.press('Start the game');
  await bea.locator('.reveal').waitFor();
  for (const page of [ann, bea]) await page.locator('.reveal').waitFor({ state: 'detached' });
  await ann.press('Menu');
  await ann.press('End game');
  await ann.press('End it for everyone');
  await bea.getByText('Keep this game').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await bea.screenshot({ path: `${SHOTS}/keep-offer.png` });
  // This phone remembers an account from some other time, and is signed out by now.
  await bea.evaluate(() => localStorage.setItem('skiddadle.account', JSON.stringify({ name: 'Bea', email: 'late@example.com', lifetime: false, gamePasses: 0 })));
  await bea.reload();
  await bea.press('Save it');
  const late = bea.locator('.account-sheet');
  await late.getByRole('heading', { name: 'Keep this game' }).waitFor();
  await late.getByLabel('Your name').fill('Bea');
  await late.getByLabel('Email').fill('late@example.com');
  await late.getByLabel('Password').fill('correct horse battery');
  await late.getByRole('checkbox').check();
  await bea.screenshot({ path: `${SHOTS}/keep-sheet.png` });
  await late.locator('.slab.go').click();
  await late.getByLabel('Email code').waitFor();
  await ann.press('Play again');
  await saves.waitFor({ state: 'attached' });
  await late.getByLabel('Email code').fill(out.code('late@example.com'));
  await late.getByRole('button', { name: 'Verify and save the game' }).click();
  await bea.getByText('This game is saved in your account.').waitFor();
  await late.waitFor({ state: 'detached' });
  await bea.locator('.waiting-line').waitFor();
  await bea.goto(SITE);
  await bea.getByRole('button', { name: /^Signed in as/ }).click();
  await late.getByRole('button', { name: /^(Won|Played)/ }).first().waitFor();
  assert.equal(await late.getByRole('button', { name: /^(Won|Played)/ }).count(), 1, 'the wrong rounds were saved');

  await ann.goto(SITE);
  await ann.getByRole('button', { name: /^Signed in as/ }).click();
  const runs = sheet.getByRole('button', { name: /^(Won|Played)/ });
  await runs.first().waitFor();
  assert.equal(await runs.count(), 3, 'not every round was saved');
  await runs.nth(1).click();
  const run = ann.locator('.past-sheet');
  await run.getByRole('heading', { name: 'Runners win' }).waitFor();
  await run.getByText(/^Hide and seek, 0:\d\d$/).waitFor();
  await run.locator('.lasted').getByText('Anonymous').waitFor();
  assert.equal(await run.getByText('Bea').count(), 0, 'somebody is named who did not want to be');
  assert.equal(await ann.locator('.archive-map').count(), 0);
  await ann.screenshot({ path: `${SHOTS}/saved-run.png` });
  // Both were over in seconds, and nobody gets on the leaderboard by that.
  await run.getByRole('button', { name: 'Close' }).click();
  await sheet.getByRole('button', { name: 'Scores' }).click();
  await sheet.getByText('Nobody is on it yet. Rounds of 2 minutes or more count').waitFor();
}

/** The admin's password opens nothing until the code from the authenticator app does. Then a copy of everything, there and back. */
async function admin() {
  const password = 'correct horse battery';
  const boss = await phone('boss');
  const sheet = boss.locator('.sheet').last();
  const panel = boss.locator('.second-step');
  const menu = async (page) => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.press('Admin panel');
  };
  await boss.goto(SITE);
  await boss.getByRole('button', { name: /^(Accounts & scores|Signed in as)/ }).click();
  await sheet.getByRole('button', { name: 'Create account' }).first().click();
  await sheet.getByLabel('Your name').fill('Boss');
  await sheet.getByLabel('Email').fill('boss@example.com');
  await sheet.getByLabel('Password').fill(password);
  await sheet.getByRole('checkbox').check();
  await sheet.locator('.slab.go').click();
  await sheet.getByLabel('Email code').waitFor();
  await sheet.getByLabel('Email code').fill(out.code('boss@example.com'));
  await sheet.locator('.slab.go').click();
  await boss.getByText('Your free game pass is ready.').first().waitFor();
  await boss.goto(SITE);
  await menu(boss);
  await boss.press('Email me a code to begin');
  await panel.getByLabel('Email code').waitFor();
  await panel.getByLabel('Email code').fill(out.code('boss@example.com'));
  await boss.press('Continue');
  await panel.getByRole('img', { name: /authenticator/ }).waitFor();
  await boss.screenshot({ path: 'test-results/admin-app.png' });
  const secret = (await panel.locator('code').innerText()).replaceAll(' ', '');
  assert.ok((await panel.getByRole('link').getAttribute('href')).includes(secret));
  await panel.getByLabel('Code from your').fill('000000');
  await boss.press('Open the admin panel');
  await panel.getByText('That code is not correct.').waitFor();
  const step = Math.floor(Date.now() / 30_000);
  await panel.getByLabel('Code from your').fill(await codeAt(secret, step));
  await boss.press('Open the admin panel');
  await boss.getByText(/^\d+ verified accounts?\./).waitFor();

  const [download] = await Promise.all([boss.waitForEvent('download'), boss.press('Download a copy')]);
  const file = `test-results/${download.suggestedFilename()}`;
  await download.saveAs(file);
  const copy = JSON.parse(readFileSync(file, 'utf8'));
  // Other games on this server may have made accounts too.
  const mine = copy.tables.accounts.find((it) => it.email === 'boss@example.com');
  assert.ok(mine, 'the copy lacks an account');
  copy.tables.accounts.push({ ...mine, id: 'e'.repeat(32), email: 'back@example.com', name: 'Back Again' });
  writeFileSync(file, JSON.stringify(copy));
  await boss.getByLabel('Copy to put back').setInputFiles(file);
  await boss.getByText('Put back 1 missing entry.').first().waitFor();
  await boss.getByLabel('Copy to put back').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"tables":{}}') });
  await boss.getByText('That file is not a copy from here.').waitFor();
  await boss.press('View all accounts');
  await boss.getByText('back@example.com').waitFor();

  // It stays open for a while on that phone. On another one the password is not enough, and a code works once.
  await boss.goto(SITE);
  await menu(boss);
  await boss.getByText(/^\d+ verified accounts?\./).waitFor();
  const other = await phone('other');
  await other.goto(SITE);
  await other.getByRole('button', { name: /^(Accounts & scores|Signed in as)/ }).click();
  await other.getByLabel('Email').fill('boss@example.com');
  await other.getByLabel('Password').fill(password);
  await other.locator('.account-sheet .slab.go').click();
  await other.getByText('Nothing here yet.').waitFor();
  await other.goto(SITE);
  await menu(other);
  const code = other.getByLabel('Code from your');
  await code.fill(await codeAt(secret, step));
  await other.press('Open the admin panel');
  await other.getByText('That code is not correct.').waitFor();
  await other.screenshot({ path: 'test-results/admin-code.png' });
  await code.fill(await codeAt(secret, step + 1));
  await other.press('Open the admin panel');
  await other.getByText(/^\d+ verified accounts?\./).waitFor();
}

/** Somebody who made the game and does not play it: a teacher, with their phone's location off. */
async function referee() {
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

let failed = false;
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${SITE}/api/where`).then((r) => r.ok, () => false)) break;
    if (i > 150) throw new Error('The server did not start.');
    await new Promise((done) => setTimeout(done, 200));
  }
  // The app trusts join links only if this file is served as it is.
  const links = await (await fetch(`${SITE}/.well-known/assetlinks.json`)).json();
  assert.equal(links[0].target.package_name, 'app.skiddadle');
  const page = await fetch(`${SITE}/BCDFG`);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  // Chat apps show these beside a shared link.
  const html = await page.text();
  assert.match(html, /og:title" content="Join game BCDFG on Skidaddle"/);
  assert.ok(html.includes(`${SITE}/preview.png`), 'the preview picture needs a whole address');
  assert.equal((await fetch(`${SITE}/preview.png`)).headers.get('content-type'), 'image/png');
  // The longest first, so that every part of "2/4" gets one of those.
  const runs = { rounds, compass, catching, signal, patchy, friends, rescue, teams, indoors, tag, practice, talk, bluetooth, layouts, updates, recovery, vip, door, account, admin, referee, saved };
  const [, part, parts] = process.argv[2]?.match(/^(\d+)\/(\d+)$/) ?? [];
  const only = part ? Object.keys(runs).filter((_, i) => i % parts === part - 1) : process.argv.slice(2);
  for (const name of only.filter((n) => !runs[n])) {
    failed = true;
    console.error(`FAIL ${name}: there is no such game. There are ${Object.keys(runs).join(', ')}.`);
  }
  await Promise.all(Object.entries(runs).filter(([name]) => !only.length || only.includes(name)).map(async ([name, run]) => {
    const from = Date.now();
    try {
      await run();
      console.log(`ok   ${name} (${Math.round((Date.now() - from) / 1000)} s)`);
    } catch (e) {
      failed = true;
      console.error(`FAIL ${name}\n${e.stack}`);
    }
  }));
  if (broken.length) {
    failed = true;
    console.error(`Errors on the page:\n${broken.join('\n')}`);
  }
  if (failed) for (const [name, page] of pages) await page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => {});
} finally {
  await browser.close();
  out.close();
  process.kill(-server.pid, 'SIGKILL');
}
process.exit(failed ? 1 : 0);
