// Builds the game for its second home, skidaddle.app, and puts it online there when asked.
// Run with: CONTACT=you@example.com node scripts/skidaddle.mjs [--deploy]
// CONTACT is printed on the legal pages, for people who want their data deleted, so it has to be read by whoever runs this site.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';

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

// Every file, with its address, for skidaddle.worker.js to hand out.
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
rmSync('.skidaddle', { recursive: true, force: true });
mkdirSync('.skidaddle');
const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== '_headers')
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/^dist/, '')).sort();
const lines = files.map((file, i) => {
  const type = TYPES[extname(file)];
  if (!type) throw new Error(`What kind of file is ${file}?`);
  copyFileSync(`dist${file}`, `.skidaddle/${i}.bin`);
  const tag = `"${createHash('sha256').update(readFileSync(`dist${file}`)).digest('hex').slice(0, 32)}"`;
  return `  ${JSON.stringify(file)}: { body: f${i}, type: ${JSON.stringify(type)}, tag: ${JSON.stringify(tag)} },`;
});
writeFileSync('.skidaddle/files.js', [...files.map((_, i) => `import f${i} from './${i}.bin';`), 'export default {', ...lines, '};', ''].join('\n'));

run('wrangler', 'deploy', '--config', 'wrangler.skidaddle.jsonc', ...(process.argv.includes('--deploy') ? [] : ['--dry-run']));
