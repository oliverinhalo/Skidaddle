// Builds the game for its second home, skidaddle.app, and puts it online there when asked.
// Run with: node scripts/skidaddle.mjs [--deploy [--without-contact]]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';

const HOME = 'https://skidaddle.app';
const deploy = process.argv.includes('--deploy');
const run = (...args) => execFileSync('npx', args, { stdio: 'inherit' });

// The legal pages say who to write to, for people who want their data deleted. Whoever runs this site keeps that address in
// Cloudflare, as the secret CONTACT, so it is not in here. Until it is saved those pages say that
// it is coming soon, which has to be asked for: --without-contact. Once saved it shows at once, without another update.
if (deploy && !process.argv.includes('--without-contact')) {
  const list = execFileSync('npx', ['wrangler', 'secret', 'list', '--config', 'wrangler.skidaddle.jsonc', '--format', 'json'], { encoding: 'utf8' });
  if (!JSON.parse(list.slice(list.indexOf('['))).some(({ name }) => name === 'CONTACT')) {
    console.error('Save the email address that people should write to about this site as the secret CONTACT of the Worker first.');
    process.exit(1);
  }
}

run('vite', 'build');
const pages = readdirSync('dist').filter((file) => /\.(html|txt|xml)$/.test(file));
for (const file of pages) {
  const page = readFileSync(`dist/${file}`, 'utf8')
    .replaceAll('https://skiddadle.jacoblevy.co.uk', HOME)
    .replaceAll('jacob@jacoblevy.co.uk', '{{contact}}');
  // Someone asking for their data to be deleted must never end up with the people who run the other site.
  if (/jacob/i.test(page)) throw new Error(`dist/${file} still names who runs the main site`);
  writeFileSync(`dist/${file}`, page);
}

// Every file, with its address, for skidaddle.worker.js to hand out.
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2',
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
  const named = type.startsWith('text/html') && readFileSync(`dist${file}`, 'utf8').includes('{{contact}}');
  return `  ${JSON.stringify(file)}: { body: f${i}, type: ${JSON.stringify(type)}, tag: ${JSON.stringify(tag)}${named ? ', named: true' : ''} },`;
});
writeFileSync('.skidaddle/files.js', [...files.map((_, i) => `import f${i} from './${i}.bin';`), 'export default {', ...lines, '};', ''].join('\n'));

run('wrangler', 'deploy', '--config', 'wrangler.skidaddle.jsonc', ...(deploy ? [] : ['--dry-run']));
