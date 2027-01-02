import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { SHOTS, SITE, STREETS, onMap, phone, readable } from './kit.mjs';

/** The map service fails for a moment, first altogether and then for single tiles, and the streets still come. */
export default async function streets() {
  const games = [
    ['list', '**/tiles.openfreemap.org/planet', 2],
    ['tiles', '**/tiles.openfreemap.org/**/*.pbf', 1],
  ];
  await Promise.all(games.map(async ([name, what, times]) => {
    const page = await phone(`streets-${name}`);
    await readable(page);
    /** How often each was refused. */
    const refused = new Map();
    await page.context().route(what, (route) => {
      const url = route.request().url(), before = refused.get(url) ?? 0;
      if (before >= times) return route.continue();
      refused.set(url, before + 1);
      return route.abort();
    });
    await page.goto(SITE);
    await page.press('Play against bots');
    await page.getByText(/^Zone set/).waitFor();
    let colours = 0, picture = '', blank = false;
    for (const from = Date.now(); colours <= STREETS && Date.now() - from < 40_000; await page.waitForTimeout(500)) {
      [colours, picture] = await onMap(page);
      blank ||= refused.size > 0 && colours <= STREETS;
    }
    writeFileSync(`${SHOTS}/streets-${name}.png`, Buffer.from(picture.split(',')[1], 'base64'));
    assert.ok(blank, `nothing was missing from the map in the first place: ${name}`);
    assert.ok(colours > STREETS, `the map stays without streets after its ${name} failed: ${colours} colours`);
    assert.ok([...refused.values()].every((n) => n === times), 'something was not asked for again');
  }));
}
