import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''));

it('runs the second site like the main one, but shares nothing of it', () => {
  const { name, vars, ...main } = read('wrangler.jsonc');
  const { name: other, vars: own, routes, workers_dev, ...rest } = read('wrangler.skidaddle.jsonc');
  expect(rest).toEqual(main);
  expect(other).not.toBe(name);
  expect(routes).toEqual([{ pattern: 'skidaddle.app', custom_domain: true }]);
  expect(workers_dev).toBe(true);
  // Neither its admins, nor its sender, nor where its money goes.
  for (const value of Object.values(vars)) expect(Object.values(own)).not.toContain(value);
});
