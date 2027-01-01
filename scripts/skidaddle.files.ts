import { pageHeaders } from '../src/shared/headers.ts';

export interface File {
  body: BodyInit; type: string; tag: string;
  /** It says who runs the site, which is filled in on the way out. */
  named?: boolean;
}

/**
 * Hands out the website's files from inside the Worker, as Cloudflare does by itself for the main site: the same addresses,
 * and what public/_headers says about each. `files` is by address, and `contact` is who to write to about the site.
 */
export async function serve(files: Record<string, File>, request: Request, contact = ''): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not an address of any file, so it gets the app like every other one.
  }
  const headers = new Headers({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY' });
  const plain = path.replace(/(\/index)?\.html$|(?<=.)\/$/, '') || '/';
  if (plain !== path && (plain === '/' || Object.hasOwn(files, `${plain}.html`))) {
    headers.set('location', plain + url.search);
    return new Response(null, { status: 307, headers });
  }
  const name = [path, `${path}.html`].find((at) => Object.hasOwn(files, at));
  // A part of an older version must not turn into the page, or a browser would keep that for a year.
  if (!name && path.startsWith('/assets/')) return new Response(null, { status: 404, headers });
  // Links like /ABCDE open the app, which reads the code from the address.
  const file = files[name ?? '/index.html'];
  // The tag is of what was built, so it cannot tell whether the name has changed since.
  if (!file.named) headers.set('etag', file.tag);
  headers.set('cache-control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable'
    : path === '/version.json' ? 'no-store'
      // Or Cloudflare puts its visitor counter in every page, and the privacy policy says that nobody is counted unasked.
      : `public, max-age=0, must-revalidate${file.type.startsWith('text/html') ? ', no-transform' : ''}`);
  // Cloudflare marks the tag as weak when it packs a file smaller on the way out.
  if (!file.named && request.headers.get('if-none-match')?.split(',').some((tag) => tag.trim().replace(/^W\//, '') === file.tag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set('content-type', file.type);
  if (file.type.startsWith('text/html')) for (const [name, value] of Object.entries(pageHeaders(url))) headers.set(name, value);
  if (request.method === 'HEAD') return new Response(null, { headers });
  if (!file.named) return new Response(file.body, { headers });
  const who = contact.trim().replace(/[<>&"]/g, '') || '(address coming soon)';
  return new Response((await new Response(file.body).text()).replaceAll('{{contact}}', () => who), { headers });
}
