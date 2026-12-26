import { Suspense, lazy, useEffect } from 'react';
import { cleanCode, isCode } from '../shared/protocol';
import { goBack } from './back';
import { locator } from './location';
import { net, useNet } from './net';
import { native } from './platform';
import { Home } from './screens/Home';
import { TagPage } from './screens/Tags';
import { tagIn, touched, useTagPage, watchTags } from './tags';
import { Toasts, tellProblem } from './ui/kit';

// The map is most of the download, so the first screen does not wait for it.
const loadGame = () => import('./screens/Game');
const Game = lazy(loadGame);

const codeIn = (path: string) => {
  const code = cleanCode(path);
  return isCode(code) && !path.includes('/') ? code : null;
};

// A touch counts once. So the link of a tag leaves the address first of all, and neither going back nor
// loading the page again can repeat it.
const key = tagIn(location.href);
if (key) {
  history.replaceState(null, '', '/');
  void touched(key);
}

export function App() {
  const { state } = useNet();
  const tag = useTagPage();

  useEffect(() => {
    const go = () => net.visit(codeIn(location.pathname.slice(1)));
    go();
    // In a browser, going back means the same as in the app. It has left the address already, so put that back.
    const popped = () => {
      if (!net.get().state || !goBack()) return go();
      const { code } = net.get();
      if (code) history.pushState(null, '', `/${code}`);
    };
    window.addEventListener('popstate', popped);
    const idle = setTimeout(loadGame, 1500);
    const offError = net.onError(tellProblem);
    const offTags = watchTags();
    let offBack = () => {};
    if (native) {
      void import('@capacitor/app').then(async ({ App: Shell }) => {
        // A join link tapped in a chat, with the app installed. Or a tag.
        const open = await Shell.addListener('appUrlOpen', ({ url }) => {
          const key = tagIn(url);
          if (key) return void touched(key);
          const code = codeIn(new URL(url).pathname.slice(1));
          if (code) net.visit(code);
        });
        // Close what is open, then go up a page. Only the first screen leads out of the app.
        const back = await Shell.addListener('backButton', () => {
          if (goBack()) return;
          if (net.get().code) net.visit(null);
          else void Shell.minimizeApp();
        });
        offBack = () => {
          void open.remove();
          void back.remove();
        };
      });
    }
    return () => {
      window.removeEventListener('popstate', popped);
      clearTimeout(idle);
      offError();
      offTags();
      offBack();
    };
  }, []);

  useEffect(() => {
    if (!state) locator.stop();
  }, [!state]);

  return (
    <>
      {state ? (
        <Suspense fallback={<div className="loading">Loading the map</div>}>
          <Game key={state.game.code} state={state} />
        </Suspense>
      ) : tag === 'looking' ? <div className="loading">Reading the tag</div>
        : tag ? <TagPage tag={tag.key} />
        : <Home />}
      <Toasts />
    </>
  );
}
