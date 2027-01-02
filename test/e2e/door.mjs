import assert from 'node:assert/strict';
import { PORT, SHOTS, SITE, inTheApp, phone } from './kit.mjs';

/** Ways in: the code on the host's screen, a browser on a phone that has the app or does not, and being heard once there. */
export default async function door() {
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
