// Looks at a page and presses its buttons, over the browser's own debugging line. Playwright can do that too, but it tells
// every page that it is always in sight. Then nothing in the page goes to sleep, and that is just what has to be looked at.

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs in the page: the first of these that can be seen, by the words on it. */
function seek(css, words, start) {
  for (const el of document.querySelectorAll(css)) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(el).visibility === 'hidden') continue;
    const says = (el.getAttribute('aria-label') ?? el.innerText ?? '').trim();
    if (words && !(start ? says.startsWith(words) : says === words)) continue;
    if (box.top < 0 || box.bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const { left, top, width, height } = el.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    return { x, y, ready: !el.disabled && el.contains(document.elementFromPoint(x, y)) };
  }
  return null;
}

export class Webview {
  #port;
  #line = null;
  #asked = new Map();
  #count = 0;

  constructor(port) {
    this.#port = port;
  }

  /** The page may have been opened afresh since the last time. */
  async #open() {
    if (this.#line?.readyState === 1) return this.#line;
    const pages = await (await fetch(`http://127.0.0.1:${this.#port}/json/list`)).json();
    const page = pages.find((p) => p.type === 'page');
    if (!page) throw new Error('There is no page.');
    const line = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((done, failed) => {
      line.onopen = done;
      line.onerror = () => failed(new Error('The page does not answer.'));
    });
    line.onmessage = ({ data }) => {
      const { id, method, params, result, error } = JSON.parse(data);
      if (method === 'Runtime.exceptionThrown') {
        const { text, exception } = params.exceptionDetails;
        console.error(`Error on the page: ${exception?.description ?? text}`);
      }
      const answer = this.#asked.get(id);
      this.#asked.delete(id);
      if (error) answer?.failed(new Error(error.message));
      else answer?.done(result);
    };
    line.onclose = () => {
      for (const { failed } of this.#asked.values()) failed(new Error('The page is gone.'));
      this.#asked.clear();
    };
    this.#line = line;
    await this.send('Runtime.enable');
    return line;
  }

  async send(method, params = {}) {
    const line = await this.#open();
    const id = ++this.#count;
    return new Promise((done, failed) => {
      const late = setTimeout(() => failed(new Error(`No answer to ${method}`)), 30_000);
      this.#asked.set(id, { done: (r) => (clearTimeout(late), done(r)), failed: (e) => (clearTimeout(late), failed(e)) });
      line.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Runs a function in the page, as if a person had asked for it. */
  async run(fn, ...args) {
    const expression = `(${fn})(...${JSON.stringify(args)})`;
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  sees = async (css, words, start = false) => (await this.run(seek, css, words, start)) !== null;

  async #wait(what, test, ms) {
    for (const end = Date.now() + ms; ; await sleep(200)) {
      let why = '';
      try {
        if (await test()) return;
      } catch (e) {
        why = `: ${e.message}`;
      }
      if (Date.now() > end) throw new Error(`Never ${what}${why}`);
    }
  }
  shows = (css, words, ms = 45_000) => this.#wait(`showed ${css} ${words ?? ''}`, () => this.sees(css, words), ms);
  hides = (css, words, ms = 45_000) => this.#wait(`took away ${css} ${words ?? ''}`, async () => !(await this.sees(css, words)), ms);

  /**
   * Waits until it lies still with nothing on top of it, and taps it as a finger does. A mouse takes the focus from a field
   * on the way down. Then the keyboard goes, the button moves, and the way up is somewhere else.
   */
  async press(words, { css = 'button', start = false, ms = 45_000 } = {}) {
    for (let tries = 1; ; tries++) {
      let at = null;
      await this.#wait(`had "${words}" to press`, async () => {
        const last = at;
        at = await this.run(seek, css, words, start);
        return at?.ready && last && at.x === last.x && at.y === last.y;
      }, ms);
      const { x, y } = at;
      await this.run((css, x, y) => {
        const wanted = document.elementFromPoint(x, y)?.closest(css);
        window.tapped = false;
        document.addEventListener('click', ({ target }) => void (window.tapped = !!wanted?.contains(target)), { capture: true, once: true });
      }, css, x, y);
      await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      // A page that was opened afresh by the tap knows nothing of it.
      for (const end = Date.now() + 2000; Date.now() < end; await sleep(100)) if ((await this.run(() => window.tapped ?? true)) === true) return;
      if (tries === 3) throw new Error(`"${words}" took no tap`);
      console.log(`     "${words}" had moved, and is tapped again`);
    }
  }

  async type(css, text) {
    await this.shows(css);
    await this.run((css) => document.querySelector(css).focus(), css);
    await this.send('Input.insertText', { text });
  }

  close() {
    this.#line?.close();
  }
}
