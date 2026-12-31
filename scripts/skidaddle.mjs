// Builds the game for its second home, skidaddle.app, and puts it online there when asked.
// Run with: CONTACT=you@example.com node scripts/skidaddle.mjs [--deploy]
// CONTACT is printed on the legal pages, for people who want their data deleted, so it has to be read by whoever runs this site.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const HOME = 'https://skidaddle.app';
const contact = process.env.CONTACT ?? '';
if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(contact)) {
  console.error('Set CONTACT to the email address that people should write to about this site.');
  process.exit(1);
}
const run = (...args) => execFileSync('npx', args, { stdio: 'inherit' });

run('vite', 'build');
const pages = readdirSync('dist').filter((file) => /\.(html|txt|xml)$/.test(file));
for (const file of pages) {
  const page = readFileSync(`dist/${file}`, 'utf8')
    .replaceAll('https://skiddadle.jacoblevy.co.uk', HOME)
    .replaceAll('jacob@jacoblevy.co.uk', contact);
  // Someone asking for their data to be deleted must never end up with the people who run the other site.
  if (/jacob/i.test(page.replaceAll(contact, ''))) throw new Error(`dist/${file} still names who runs the main site`);
  writeFileSync(`dist/${file}`, page);
}
run('wrangler', 'deploy', '--config', 'wrangler.skidaddle.jsonc', ...(process.argv.includes('--deploy') ? [] : ['--dry-run']));
