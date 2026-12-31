// The way in to the second site: the same server, with the website's files packed in with it. Those files usually go up on
// their own, but where this site is put online from only one key can be used, and Cloudflare wants another for them.
import files from '../.skidaddle/files.js';
import server from '../src/server/index.ts';
import { serve } from './skidaddle.files.js';

export { AccountStore, GameRoom } from '../src/server/index.ts';

/** What goes out without asking the server, as "run_worker_first" has it in wrangler.jsonc. */
const DIRECT = /^\/assets\/|\.(png|svg|json|webmanifest)$/;
const ASSETS = { fetch: async (request) => serve(files, request) };

export default {
  ...server,
  fetch: (request, env, ctx) => DIRECT.test(new URL(request.url).pathname) ? serve(files, request) : server.fetch(request, { ...env, ASSETS }, ctx),
};
