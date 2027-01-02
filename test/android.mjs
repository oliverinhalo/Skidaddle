// Plays a round in the real Android app, on a running emulator, against the built site. It looks at what only Android
// knows: whether the app may run in a pocket, whether it holds the screen on, and whether the alarm gets through.
// The app has to be a debug build that opens http://localhost:8792. See .github/workflows/apps.yml.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Webview } from './webview.mjs';

const PORT = 8792;
const PAGE = 8793;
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
/** Out of sight, long enough for the page to know, and back. Something else may change just before that. */
async function away(setting, then = 'true') {
  sh(`${setting}; am start -a android.settings.SETTINGS`);
  try {
    await until('the app is out of sight', () => /mCurrentFocus=.*settings/i.test(sh('dumpsys window')));
    await sleep(2500);
  } finally {
    sh(`${then}; am start -n ${APP}/.MainActivity`);
  }
}

mkdirSync(SHOTS, { recursive: true });
const server = spawn(
  process.execPath,
  ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--port', String(PORT), '--inspector-port', '0', '--var', 'FREE_HOSTING:true',
    '--persist-to', mkdtempSync(join(tmpdir(), 'skiddadle-')), '--show-interactive-dev-session=false'],
  { stdio: 'ignore', detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
);

/** Bob hosts the game and hunts. He is a few lines of code, so that the emulator has the computer to itself. */
async function hostGame() {
  const made = await fetch(`${SITE}/api/games`, { method: 'POST', body: '{}' });
  const { code, hostKey, error } = await made.json();
  assert.ok(made.ok, `no game to play: ${error}`);
  const ws = new WebSocket(`ws://localhost:${PORT}/api/games/${code}/ws`);
  const bob = { code, state: null, send: (m) => ws.send(JSON.stringify(m)), player: (name) => bob.state?.players.find((p) => p.name === name) };
  ws.onmessage = ({ data }) => {
    const m = typeof data === 'string' ? JSON.parse(data) : {};
    if (m.t === 'state') bob.state = m;
  };
  await new Promise((done, fail) => {
    ws.onopen = done;
    ws.onerror = () => fail(new Error('Bob could not get into his game'));
  });
  bob.send({ t: 'join', name: 'Bob', hostKey });
  bob.send({ t: 'zone', zone: { type: 'circle', center: MID, radius: 300 } });
  bob.send({ t: 'settings', patch: { headStart: 0, shrinks: 0, grace: 120 } });
  setInterval(() => ws.readyState === 1 && bob.state?.game.phase === 'active' && bob.send({ t: 'loc', ...MID, acc: 5 }), 5000);
  return bob;
}

/** Android's own screens may stop and start again, and everything is black until they are back. */
async function settle() {
  let screens;
  let since;
  await until('the phone has settled', () => {
    const now = sh('pidof com.android.systemui');
    if (now !== screens) [screens, since] = [now, Date.now()];
    return Date.now() - since > 15_000;
  }, 120_000);
}
/** What Android runs for the app while its screen is off. Without it, the game stops a minute later. */
const serves = () => /isForeground=true/.test(sh(`dumpsys activity services ${APP}`));
/** When something happened, in the way that Android writes it down. */
const clock = () => sh("date '+%m-%d %H:%M:%S.000'").trim();

async function play() {
  await until('the site is up', async () => (await fetch(`${SITE}/api/where`)).ok);
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
  adb('logcat', '-G', '16M');
  // With every permission that Android would ask for, because those questions are not what this is about.
  adb('install', '-r', '-g', process.argv[2]);
  sh('settings put secure location_mode 3; input keyevent 82');
  stand(0, 0);
  // Going back with a finger from the edge, as on any new phone.
  sh('cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.gestural');
  // Not on a charger, or it would never be as sleepy as a phone in a pocket. New phones start their screens again then.
  sh('dumpsys battery unplug');
  await settle();
  const bob = await hostGame();

  // The same link as "Open in the app" on the website, for somebody who scanned the code.
  sh(`am start -W 'intent://${process.env.SERVER_URL.replace('https://', '')}/${bob.code}#Intent;scheme=https;package=${APP};end'`);
  let ada;
  await until('a link opens the app', async () => {
    adb('forward', `tcp:${PAGE}`, `localabstract:webview_devtools_remote_${sh(`pidof ${APP}`).trim()}`);
    ada = new Webview(PAGE);
    return ada.sees('.home');
  });
  const state = () => ada.run(() => `${document.visibilityState}, ${document.querySelector('.alarm') ? 'with' : 'without'} an alarm, at ${location.pathname}`);
  await ada.shows('.joining .code', bob.code);
  await ada.type('input', 'Ada');
  await ada.press('Join game');
  await ada.shows('.waiting-line');
  await ada.press('Turn on location');
  await until('the app knows where it is', () => bob.player('Ada')?.gps === 'ok');
  await until('Android keeps the location going', serves);

  await part('background', async () => {
    const asks = ['*', 'Keep playing with the screen off'];
    const allowed = () => sh('dumpsys deviceidle whitelist').includes(APP);
    await ada.shows(...asks);
    assert.ok(!allowed());
    shot('background');
    await ada.press('Allow');
    await sleep(1500);
    shot('question');
    await tap('Allow');
    await until('Android lets it run in the background', allowed);
    await ada.hides(...asks);
  });

  await part('restricted', async () => {
    const off = ['*', 'Background use is turned off'];
    await away(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND ignore`);
    await ada.shows(...off, 15_000);
    await until('everyone sees that this phone would stop', () => bob.player('Ada').stops);
    shot('restricted');
    console.log(`ok   it says when background use is turned off (${serves() ? 'still' : 'no longer'} served)`);
    await away(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);
    await ada.hides(...off, 15_000);
    await until('and that it would not any more', () => !bob.player('Ada').stops);
    await until('and the location goes on with it', serves, 15_000);
    await away(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND ignore`, `cmd appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);
    await until('also when it was off and on again before they came back', serves, 15_000);
  });
  sh(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);

  await part('volume', async () => {
    const level = () => Number(sh('dumpsys audio').match(/^- STREAM_MUSIC:[^]*?streamVolume:(\d+)/m)[1]);
    // The button on the side, all 15 steps of it. Android takes no notice of a command that sets the volume.
    sh(`input keyevent${' VOLUME_DOWN'.repeat(16)}`);
    await until('the phone is turned down', () => level() === 0);
    await ada.shows('*', 'Your phone is turned down');
    shot('quiet');
    await ada.press('Turn it up');
    await until('the volume goes up', () => level() >= 9);
    await ada.hides('*', 'Your phone is turned down');
  });
  shot('lobby');

  bob.send({ t: 'pin', id: bob.player('Bob').id, pin: 'hunter' });
  bob.send({ t: 'pin', id: bob.player('Ada').id, pin: 'runner' });
  bob.send({ t: 'start' });
  await ada.shows('.side-chip.side-runner');
  await part('awake', async () => {
    await until('the screen is held on', () => /mHoldScreenWindow=.*app\.skiddadle/.test(sh('dumpsys window')));
    await until('the phone is kept awake', () => /PARTIAL_WAKE_LOCK\s+'skiddadle:game'/.test(sh('dumpsys power')));
  });
  await ada.hides('.reveal');
  await sleep(1000);
  shot('game');

  await part('back', async () => {
    const [wide, high] = sh('wm size').match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
    await ada.press('Menu');
    await ada.shows('dialog.sheet');
    await sleep(1000);
    // Off the edge at once, or Android takes it for a finger that rests there. Then it waits, so that there is time to look.
    const finger = (what, across) => `input motionevent ${what} ${Math.round(across * wide)} ${Math.round(high / 2)}`;
    sh([finger('DOWN', 0.005), finger('MOVE', 0.08), finger('MOVE', 0.2), finger('MOVE', 0.4)].join('; '));
    await until('the menu follows the finger that goes back', () => ada.run(() => new DOMMatrix(getComputedStyle(document.querySelector('dialog.sheet')).transform).m42 > 20), 5000);
    shot('back');
    assert.equal(await ada.run(() => getSelection().toString()), '', 'the finger selected words');
    sh([finger('MOVE', 0.5), finger('UP', 0.5)].join('; '));
    await ada.hides('dialog.sheet');
    await ada.press('Menu');
    await ada.shows('dialog.sheet');
    sh('input keyevent 4');
    await ada.hides('dialog.sheet');
    assert.ok(await ada.sees('.side-chip'), 'back took her out of the game');
    console.log('ok   back closes the menu, by finger and by button');
  });

  const awake = () => sh('dumpsys power').includes('mWakefulness=Awake');
  await part('pocket', async () => {
    sh('input keyevent 223');
    await until('the screen is off', () => !awake());
    await sleep(3000);
    // What Android does by itself after a minute, to an app that has nothing left to run for.
    sh(`cmd activity make-uid-idle ${APP}`);
    await sleep(20_000);
    console.log(`     the page is ${await state()}`);
    assert.ok(!awake(), 'the screen came on by itself');
    assert.ok(serves(), 'Android no longer keeps the location going');
    assert.ok(!/'skiddadle:game' DISABLED/.test(sh('dumpsys power')), 'Android no longer keeps the phone awake');
    assert.ok(!bob.player('Ada').lost && bob.player('Ada').online, 'the game lost sight of her with the screen off');
    console.log('ok   the game goes on with the screen off');
  });
  const out = clock();
  await part('alarm', async () => {
    stand(0, 900);
    try {
      await until('the alarm lights up the screen', awake);
    } finally {
      console.log(`     the page is ${await state()}`);
    }
    await sleep(1500);
    shot('alarm');
    await until('the game shows on top of the lock screen', () => /mCurrentFocus=.*app\.skiddadle/.test(sh('dumpsys window')));
    await ada.shows('.alarm');
    await until('a message says so too', () => /Notification\(channel=alarm/.test(sh('dumpsys notification')));
  });
  const lines = (what) => sh(`dumpsys ${what}`).split('\n').map((line) => line.trim());
  await part('siren', () => until('the siren sounds as an alarm', () => lines('audio').some((line) => /^AudioPlaybackConfiguration.*state:started.*USAGE_ALARM/.test(line)), 30_000));
  await part('buzz', () => until('it buzzes as an alarm', () => lines('vibrator_manager').some((line) => line.includes(APP) && /ALARM/.test(line) && line > out), 20_000));
  for (const what of ['audio', 'vibrator_manager', 'window', 'power', `activity services ${APP}`]) writeFileSync(`${SHOTS}/android-${what.split(' ')[0]}.txt`, sh(`dumpsys ${what}`));

  // The rest takes a screen that is on.
  sh('input keyevent 224');
  stand(0, 0);
  await until('the alarm stops back inside', async () => !(await ada.sees('.alarm')));
  bob.send({ t: 'end' });
  await until('the game is over', () => ada.sees('button', 'What happened', true));
  await part('sleep', () => until('the phone may sleep again', () => !sh('dumpsys power').match(/Wake Locks:[\s\S]*?\n\n/)?.[0].includes('skiddadle:game')));
  shot('results');
  await part('clock', async () => {
    const night = await ada.run(() => document.documentElement.dataset.theme === 'night');
    const { channels } = await sharp(adb('exec-out', 'screencap', '-p')).extract({ left: 0, top: 0, width: 20, height: 20 }).stats();
    assert.equal(channels[0].mean < 80, night, `behind the clock it is ${channels[0].mean} bright, and the page is ${night ? 'dark' : 'light'}`);
    console.log('ok   the clock is on the same colour as the page');
  });

  await ada.press('Share the result');
  await part('video', async () => {
    await ada.shows('video.poster', undefined, 90_000);
    const [size, type] = await ada.run(async () => {
      const { size, type } = await (await fetch(document.querySelector('video.poster').src)).blob();
      return [size, type];
    });
    assert.ok(size > 50_000 && /^video\//.test(type), `the video is ${size} bytes of ${type}`);
    console.log(`ok   the video is ${size} bytes of ${type}`);
  });
  shot('video');
  await ada.press('Share');
  await until('Android asks which app to send it with', () => /mCurrentFocus=.*(chooser|resolver)/i.test(sh('dumpsys window')));
  await sleep(1500);
  shot('share');
  await part('uninvited', async () => {
    const opened = sh('logcat -d -b system').match(/START u0 .*/g) ?? [];
    assert.ok(opened.some((line) => line.includes(APP)), 'nothing is known about what was opened');
    assert.ok(!opened.some((line) => line.includes('REQUEST_SCHEDULE_EXACT_ALARM')), 'the app opened a page of the settings that nobody asked for');
    console.log('ok   no page of the settings opened by itself');
  });

  // Last, because Google's own warning for a low battery brings the screens of an emulator down.
  await part('battery', async () => {
    sh(`am start -n ${APP}/.MainActivity`);
    sh('dumpsys battery set level 14');
    await until('everyone sees the battery is low', () => bob.player('Ada').battery === 14);
    sh('dumpsys battery set level 80');
    await until('and that it is not any more', () => bob.player('Ada').battery === null);
  });

  await part('leaving', async () => {
    const back = () => sh('input keyevent 4');
    if (await ada.sees('dialog.sheet')) back();
    await ada.hides('dialog.sheet');
    back();
    await ada.press('Leave game', { css: 'dialog.sheet button' });
    await ada.shows('.home');
    await sleep(1500);
    back();
    await until('back on the first screen leaves the app', () => !/mCurrentFocus=.*app\.skiddadle/.test(sh('dumpsys window')));
  });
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
}
process.exit(failed ? 1 : 0);
