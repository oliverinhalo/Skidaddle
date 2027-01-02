import { WorkerEntrypoint, env } from 'cloudflare:workers';

export { AccountStore, GameRoom, default } from '../src/server/index';

/** Email and payments go to the stand-in from `outside.ts`, when the test says where that is. */
const { OUTSIDE } = env as { OUTSIDE?: string };
const real = globalThis.fetch;
if (OUTSIDE) {
  globalThis.fetch = ((to: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(to instanceof Request ? to.url : to);
    return ['api.resend.com', 'api.sumup.com'].includes(url.hostname) ? real(`${OUTSIDE}${url.pathname}`, init) : real(to, init);
  }) as typeof fetch;
}

/** Takes the place of Cloudflare's speech model in the browser games. `e2e/kit.mjs` gets the sound, and makes up the words. */
export class Model extends WorkerEntrypoint<{ WORDS: string }> {
  async run(model: string, input: object) {
    const res = await fetch(this.env.WORDS, { method: 'POST', body: JSON.stringify({ model, ...input }) });
    if (!res.ok) throw new Error('The model is not well');
    return res.json();
  }
}
