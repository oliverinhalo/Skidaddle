// Plays a round in the real Android app, on a running emulator, against the built site. It looks at what only Android
// knows: whether the app may run in a pocket, whether it holds the screen on, and whether the alarm gets through.
// The app has to be a debug build that opens http://localhost:8792. See .github/workflows/apps.yml.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _android } from 'playwright';

const PORT = 8792;
const SITE = `http://localhost:${PORT}`;
const APP = 'app.skiddadle';
const SHOTS = 'test-results';
const MID = { lat: 51.5073, lng: -0.1657 };

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1e8, timeout: 60_000 });
const sh = (command) => adb('shell', command).toString();
const shot = (name) => writeFileSync(`${SHOTS}/android-${name}.png`, adb('exec-out', 'screencap', '-p'));
/** Metres from the middle of the zone. */
const stand = (east, north) =>
  adb('emu', 'geo', 'fix', String(MID.lng + east / (111_195 * Math.cos((MID.lat * Math.PI) / 180))), String(MID.lat + north / 111_195));

async function until(what, test, ms = 45_000) {
  for (const end = Date.now() + ms; ; await sleep(500)) {
    let got;
    try {
      got = await test();
    } catch (e) {
      got = null;
      if (Date.now() > end) throw new Error(`${what}: ${e.message}`);
    }
    if (got) return console.log(`ok   ${what}`);
    if (Date.now() > end) throw new Error(`Never happened: ${what}`);
  }
}
/** Presses something that belongs to Android and not to the page. */
async function tap(text) {
  await until(`Android shows "${text}"`, () => {
    sh('uiautomator dump /sdcard/ui.xml');
    const node = sh('cat /sdcard/ui.xml').match(/<node [^>]*>/g)?.find((n) => n.toLowerCase().includes(`text="${text.toLowerCase()}"`));
    const [left, top, right, bottom] = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number) ?? [];
    if (!right) return false;
    sh(`input tap ${(left + right) / 2} ${(top + bottom) / 2}`);
    return true;
  });
}

let failed = false;
/** One thing that goes wrong does not keep the rest from being looked at. A run takes minutes. */
async function part(name, run) {
  try {
    await run();
  } catch (e) {
    failed = true;
    console.error(`FAIL ${name}: ${e.stack}`);
    shot(`failed-${name}`);
  }
}
/** Out of sight, long enough for the page to know, and back. */
async function away(setting) {
  sh(`${setting}; am start -a android.settings.SETTINGS`);
  await until('the app is out of sight', () => /mCurrentFocus=.*settings/i.test(sh('dumpsys window')));
  await sleep(2500);
  sh(`am start -n ${APP}/.MainActivity`);
}

mkdirSync(SHOTS, { recursive: true });
const server = spawn(
  process.execPath,
  ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--inspector-port', '0',
    '--persist-to', mkdtempSync(join(tmpdir(), 'skiddadle-')), '--show-interactive-dev-session=false'],
  { stdio: 'ignore', detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
);

/** Bob hosts the game and hunts. He is a few lines of code, so that the emulator has the computer to itself. */
async function hostGame() {
  const { code, hostKey } = await (await fetch(`${SITE}/api/games`, { method: 'POST', body: '{}' })).json();
  const ws = new WebSocket(`ws://localhost:${PORT}/api/games/${code}/ws`);
  const bob = { code, state: null, send: (m) => ws.send(JSON.stringify(m)), player: (name) => bob.state?.players.find((p) => p.name === name) };
  ws.onmessage = ({ data }) => {
    const m = typeof data === 'string' ? JSON.parse(data) : {};
    if (m.t === 'state') bob.state = m;
  };
  await new Promise((done) => (ws.onopen = done));
  bob.send({ t: 'join', name: 'Bob', hostKey });
  bob.send({ t: 'zone', zone: { type: 'circle', center: MID, radius: 300 } });
  bob.send({ t: 'settings', patch: { headStart: 0, shrinks: 0, grace: 120 } });
  setInterval(() => ws.readyState === 1 && bob.state?.game.phase === 'active' && bob.send({ t: 'loc', ...MID, acc: 5 }), 5000);
  return bob;
}

async function play() {
  await until('the site is up', async () => (await fetch(`${SITE}/api/where`)).ok);
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
  // With every permission that Android would ask for, because those questions are not what this is about.
  adb('install', '-r', '-g', process.argv[2]);
  sh('settings put secure location_mode 3; cmd notification allow_listener none 2>/dev/null; input keyevent 82');
  stand(0, 0);
  const bob = await hostGame();

  sh(`am start -W -n ${APP}/.MainActivity`);
  const [device] = await _android.devices();
  const open = async () => {
    const page = await (await device.webView({ pkg: APP }, { timeout: 60_000 })).page();
    page.setDefaultTimeout(45_000);
    return page;
  };
  const ada = await open();
  ada.on('pageerror', (e) => console.error(`Error on the page: ${e.message}`));
  await ada.goto(`${SITE}/${bob.code}`);
  await ada.getByLabel('Your name').fill('Ada');
  await ada.getByRole('button', { name: 'Join game' }).click();
  await ada.locator('.waiting-line').waitFor();
  await ada.getByRole('button', { name: 'Turn on location' }).click();
  await until('the app knows where it is', () => bob.player('Ada')?.gps === 'ok');

  await part('background', async () => {
    const asks = ada.getByText('Keep playing with the screen off');
    const allowed = () => sh('dumpsys deviceidle whitelist').includes(APP);
    await asks.waitFor();
    assert.ok(!allowed());
    shot('background');
    await ada.getByRole('button', { name: 'Allow', exact: true }).click();
    await sleep(1500);
    shot('question');
    await tap('Allow');
    await until('Android lets it run in the background', allowed);
    await asks.waitFor({ state: 'detached' });
  });

  await part('restricted', async () => {
    const off = ada.getByText('Background use is turned off');
    await away(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND ignore`);
    console.log(`     Android says ${sh(`cmd appops get ${APP} RUN_ANY_IN_BACKGROUND`).trim()}`);
    console.log(`     the app says ${await ada.evaluate(async () => JSON.stringify(await window.Capacitor.Plugins.Shell.background()))}`);
    await off.waitFor({ timeout: 15_000 });
    await until('everyone sees that this phone would stop', () => bob.player('Ada').stops);
    shot('restricted');
    console.log('ok   it says when background use is turned off');
    await away(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);
    await off.waitFor({ state: 'detached', timeout: 15_000 });
    await until('and that it would not any more', () => !bob.player('Ada').stops);
  });
  sh(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);

  await part('battery', async () => {
    sh('dumpsys battery unplug; dumpsys battery set level 14');
    await until('everyone sees the battery is low', () => bob.player('Ada').battery === 14);
    shot('lobby');
    sh('dumpsys battery set level 80');
    await until('and that it is not any more', () => bob.player('Ada').battery === null);
  });
  // Not on a charger, or the phone would never be as sleepy as one in a pocket.
  sh('dumpsys battery unplug; dumpsys battery set level 80');

  bob.send({ t: 'pin', id: bob.player('Bob').id, pin: 'hunter' });
  bob.send({ t: 'pin', id: bob.player('Ada').id, pin: 'runner' });
  bob.send({ t: 'start' });
  await ada.locator('.side-chip.side-runner').waitFor();
  await part('awake', async () => {
    await until('the screen is held on', () => /mHoldScreenWindow=.*app\.skiddadle/.test(sh('dumpsys window')));
    await until('the phone is kept awake', () => /PARTIAL_WAKE_LOCK\s+'skiddadle:game'/.test(sh('dumpsys power')));
  });
  await ada.locator('.reveal').waitFor({ state: 'detached' });
  shot('game');

  const awake = () => sh('dumpsys power').includes('mWakefulness=Awake');
  await part('pocket', async () => {
    sh('input keyevent 223');
    await until('the screen is off', () => !awake());
    // Long enough for Android to have stopped an app that it does not want to run.
    await sleep(20_000);
    assert.ok(!awake(), 'the screen came on by itself');
    assert.ok(!bob.player('Ada').lost && bob.player('Ada').online, 'the game lost sight of her with the screen off');
    console.log('ok   the game goes on with the screen off');
  });
  await part('alarm', async () => {
    stand(0, 900);
    await until('the alarm lights up the screen', awake);
    await sleep(1500);
    shot('alarm');
    await until('the game shows on top of the lock screen', () => /mCurrentFocus=.*app\.skiddadle/.test(sh('dumpsys window')));
    await ada.locator('.alarm').waitFor();
  });
  await part('siren', () => until('the siren sounds as an alarm', () => sh('dumpsys audio').split('\n').some((line) => /AudioPlaybackConfiguration/.test(line) && /USAGE_ALARM/.test(line)), 20_000));
  await part('buzz', () => until('it buzzes as an alarm', () => sh('dumpsys vibrator_manager').split('\n').some((line) => line.includes(APP) && /ALARM/.test(line)), 20_000));
  for (const what of ['audio', 'vibrator_manager', 'window', 'power']) writeFileSync(`${SHOTS}/android-${what}.txt`, sh(`dumpsys ${what}`));

  // The rest takes a screen that is on.
  sh('input keyevent 224');
  stand(0, 0);
  await ada.locator('.alarm').waitFor({ state: 'detached' });
  bob.send({ t: 'end' });
  await ada.getByRole('button', { name: /^What happened/ }).waitFor();
  await part('sleep', () => until('the phone may sleep again', () => !sh('dumpsys power').match(/Wake Locks:[\s\S]*?\n\n/)?.[0].includes('skiddadle:game')));
  shot('results');

  await ada.getByRole('button', { name: 'Share the result' }).click();
  await ada.locator('video.poster').waitFor({ timeout: 90_000 });
  console.log(`     the video is ${await ada.locator('video.poster').evaluate(async (v) => {
    const { size, type } = await (await fetch(v.src)).blob();
    return `${size} bytes of ${type}`;
  })}`);
  shot('video');
  await ada.getByRole('button', { name: 'Share', exact: true }).click();
  await until('Android asks which app to send it with', () => /mCurrentFocus=.*(chooser|resolver)/i.test(sh('dumpsys window')));
  await sleep(1500);
  shot('share');
}

try {
  await Promise.race([play(), sleep(8 * 60_000).then(() => { throw new Error('This takes far too long.'); })]);
} catch (e) {
  failed = true;
  console.error(`FAIL ${e.stack}`);
  try {
    shot('failed');
  } catch (e) {
    console.error(`No picture: ${e.message}`);
  }
} finally {
  process.kill(-server.pid, 'SIGKILL');
  if (failed) writeFileSync(`${SHOTS}/android-log.txt`, adb('logcat', '-d', '-t', '20000'));
}
process.exit(failed ? 1 : 0);
