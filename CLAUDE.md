# Skidaddle, for Claude

[docs/how-it-works.md](docs/how-it-works.md) says which file does what, [docs/design.md](docs/design.md) how the app should look and sound, and [CONTRIBUTING.md](CONTRIBUTING.md) what to run before a pull request.

## Find, then read

`src/server/game.ts` and `src/client/screens/Play.tsx` are long. Search for the message or the method first (`grep -n "case 'pause'"`, `grep -n "private locate"`), and read only the lines round it. Leave out `package-lock.json`, `android`, `ios` and `dist` when searching.

## Run

- Node 24. A Claude cloud session starts with an older one: `export PATH=/opt/node24/bin:$PATH`.
- One file: `npx vitest run test/game.test.ts`. All of it: `--shard=1/2` and `--shard=2/2` side by side.
- The browser games play what is in `dist`, so build first: `npm run -s build && npm run -s e2e -- practice`.

## Easily forgotten

- A new message from a phone needs its type in `src/shared/protocol.ts`, a line in `src/client/outbox.ts` for when there is no signal, and a place in `KINDS` in `test/random.test.ts`.
- A new field of `GameData` needs a default where stored games are loaded, or games that are being played break with the update.
- A test that uses anything from `src/client` belongs in `test/client`. Elsewhere the type check does not know `document`.
- `wrangler.jsonc` and `wrangler.skidaddle.jsonc` change together.
- The repository is public. No keys, no passwords, and no email address of an admin, in tests and commits either.
