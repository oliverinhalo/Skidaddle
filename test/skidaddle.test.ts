import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { serve } from '../scripts/skidaddle.files.js';

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));

it('runs the second site like the main one, but shares nothing of it', () => {
  const { name, vars, main: _, assets, ...main } = read('wrangler.jsonc');
  const { name: other, vars: own, main: way, routes, workers_dev, preview_urls, ...rest } = read('wrangler.skidaddle.jsonc');
  expect(rest).toEqual(main);
  expect(way).toBe('scripts/skidaddle.worker.js');
  // The files that go out without asking the server are the ones in skidaddle.worker.js.
  expect(assets.run_worker_first).toEqual(['/*', '!/assets/*', '!/*.png', '!/*.svg', '!/*.json', '!/*.webmanifest']);
  expect(other).not.toBe(name);
  expect(routes).toEqual([{ pattern: 'skidaddle.app', custom_domain: true }]);
  expect([workers_dev, preview_urls]).toEqual([false, false]);
  // Neither its admins, nor its sender, nor where its money goes.
  for (const value of Object.values(vars)) expect(Object.values(own)).not.toContain(value);
});

describe('the files of the second site', () => {
  const file = (body: string, type = 'text/html') => ({ body, type, tag: `"${body}"` });
  const files = {
    '/index.html': file('app'), '/terms.html': file('terms'), '/version.json': file('build', 'application/json'), '/assets/a-1.js': file('code', 'text/javascript'),
  };
  const ask = (path: string, init?: RequestInit) => serve(files, new Request(`https://skidaddle.app${path}`, init));

  it('opens the app for the front page and for a game code, and the legal pages by name', async () => {
    for (const path of ['/', '/ABCDE', '/ABCDE?x=1', '/%E0%A4%A', '/constructor']) expect(await ask(path).text()).toBe('app');
    expect(await ask('/terms').text()).toBe('terms');
    for (const [path, to] of [['/terms.html', '/terms'], ['/terms/?a=1', '/terms?a=1'], ['/index.html', '/']]) {
      expect([ask(path).status, ask(path).headers.get('location')]).toEqual([307, to]);
    }
  });

  it('keeps the parts of a version for good, and never keeps the page or which version it is', () => {
    expect(ask('/assets/a-1.js').headers.get('cache-control')).toContain('immutable');
    // Nor may Cloudflare put its visitor counter in it.
    expect(ask('/').headers.get('cache-control')).toBe('public, max-age=0, must-revalidate, no-transform');
    expect(ask('/version.json').headers.get('cache-control')).toBe('no-store');
    expect(ask('/assets/gone.js').status).toBe(404);
    for (const path of ['/', '/assets/a-1.js', '/terms.html']) expect(ask(path).headers.get('x-frame-options')).toBe('DENY');
  });

  it('does not send again what the browser has', () => {
    for (const tag of ['"app"', 'W/"app"', '"old", W/"app"']) expect(ask('/', { headers: { 'if-none-match': tag } }).status).toBe(304);
    expect(ask('/', { headers: { 'if-none-match': '"old"' } }).status).toBe(200);
    expect(ask('/', { method: 'POST' }).status).toBe(405);
  });
});
