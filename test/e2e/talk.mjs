import assert from 'node:assert/strict';
import { PORT, SHOTS, SITE, ears, metres, model, phone } from './kit.mjs';

/** A hunter who is the host, two runners, and someone who only has the code: who hears, who reads, and who may talk to everyone. */
export default async function talk() {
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
  // Words on the screen do not get in the way of a finger that rests there. What somebody wrote can be copied.
  const marked = async (what) => {
    await what.click({ clickCount: 3 });
    return bob.evaluate(() => getSelection().toString().trim());
  };
  assert.equal(await marked(bob.getByRole('heading', { name: 'Messages' })), '');
  assert.equal(await marked(bob.getByRole('log').getByText('On my way')), 'On my way');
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
