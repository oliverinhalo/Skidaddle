import { WorkerEntrypoint } from 'cloudflare:workers';

export { AccountStore, GameRoom, default } from '../src/server/index';

/** Takes the place of Cloudflare's speech model in the browser games. `e2e.mjs` gets the sound, and makes up the words. */
export class Model extends WorkerEntrypoint<{ WORDS: string }> {
  async run(model: string, input: object) {
    const res = await fetch(this.env.WORDS, { method: 'POST', body: JSON.stringify({ model, ...input }) });
    if (!res.ok) throw new Error('The model is not well');
    return res.json();
  }
}
