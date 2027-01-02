// Redraws docs/screens.png, the picture in the README, from a real game. Run `npm run build` first, then: node scripts/screens.mjs
import sharp from 'sharp';
import { SITE, close, metres, phone } from '../test/e2e/kit.mjs';

const [WIDTH, HEIGHT, GAP] = [390, 844, 28];
const sharpest = { deviceScaleFactor: 2 };
const shots = [];
const shoot = async (page) => void shots.push(await page.screenshot());

try {
  while (!(await fetch(SITE).then((r) => r.ok, () => false))) await new Promise((done) => setTimeout(done, 200));
  const home = await phone('home', sharpest);
  const ada = await phone('ada', sharpest);
  const bob = await phone('bob', { ...sharpest, at: metres(60, 190), colorScheme: 'dark', permissions: ['geolocation', 'accelerometer', 'gyroscope', 'magnetometer'] });
  const cat = await phone('cat', { ...sharpest, at: metres(-170, 40) });
  const dan = await phone('dan', { ...sharpest, at: metres(190, -30) });

  // It may be dark at this place just now, and then the map turns dark by itself.
  for (const page of [ada, cat, dan]) await page.context().addInitScript(() => localStorage.setItem('skiddadle.theme', '"day"'));

  await home.goto(SITE);
  // Always the same moment of the chase.
  await home.locator('.reel-now', { hasText: '4:09' }).waitFor();
  await shoot(home);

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
  await ada.getByRole('button', { name: /^Ada plays/ }).click();
  await ada.getByRole('button', { name: /^Blitz/ }).click();
  await ada.press(/^Objectives/);
  await ada.getByRole('button', { name: /More rules/ }).click();
  for (let i = 0; i < 3; i++) await ada.press('Less: Head start for runners');
  for (let i = 0; i < 3; i++) await ada.press('Less: Ping runners every');
  await ada.press('Start the game');
  for (const page of [ada, bob, cat, dan]) await page.locator('.reveal').waitFor({ state: 'detached' });

  // A hunter's map, a few seconds after a ping.
  await ada.locator('.pip-ping').nth(2).waitFor({ state: 'attached', timeout: 60_000 });
  await ada.waitForTimeout(3000);
  await shoot(ada);

  // A runner at night, by compass. There is none here to turn, so this says what one would.
  await bob.press('Compass');
  await bob.evaluate(() => void setInterval(() => window.dispatchEvent(
    new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 330, beta: 40, gamma: 0, absolute: true })), 20));
  await bob.getByText(/^You are facing/).waitFor();
  await bob.waitForTimeout(1500);
  await shoot(bob);

  await cat.press(/^Messages/);
  const say = async (page, to, text) => {
    await page.getByLabel(to).fill(text);
    await page.press('Send');
  };
  await dan.press(/^Messages/);
  await say(dan, 'Write to runners', 'Hunter by the lake, heading north');
  await say(cat, 'Write to runners', 'I am behind the boat house');
  await dan.press('Split up');
  await say(cat, 'Write to runners', 'On my way to number 2');
  await cat.getByText('On my way to number 2').waitFor();
  await cat.waitForTimeout(500);
  await shoot(cat);

  await ada.press('Menu');
  await ada.press('End game');
  await ada.press('End it for everyone');
  await ada.getByRole('heading', { name: /win$/ }).waitFor();
  await ada.waitForTimeout(4000);
  await shoot(ada);
} finally {
  await close();
}

const corners = Buffer.from(`<svg width="${WIDTH * 2}" height="${HEIGHT * 2}"><rect width="100%" height="100%" rx="72"/></svg>`);
const edge = Buffer.from(`<svg width="${WIDTH * 2}" height="${HEIGHT * 2}"><rect x="1" y="1" width="${WIDTH * 2 - 2}" height="${HEIGHT * 2 - 2}" rx="71" fill="none" stroke="#8886" stroke-width="2"/></svg>`);
const pictures = await Promise.all(shots.map(async (input, i) => ({
  input: await sharp(input).composite([{ input: corners, blend: 'dest-in' }, { input: edge }]).png().toBuffer(),
  left: i * (WIDTH + GAP) * 2, top: 0,
})));
const all = await sharp({ create: { width: (shots.length * (WIDTH + GAP) - GAP) * 2, height: HEIGHT * 2, channels: 4, background: '#0000' } })
  .composite(pictures).png().toBuffer();
await sharp(all).resize({ width: 2400 }).png({ palette: true, quality: 90 }).toFile('docs/screens.png');
process.exit();
