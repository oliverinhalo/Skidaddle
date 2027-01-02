import { Suspense, lazy, useEffect } from 'react';
import { cleanCode, isCode } from '../shared/protocol';
import { loadAnalytics } from './analytics';
import { goBack, holdPlace } from './back';
import { locator } from './location';
import { canDraw } from './map/can';
import { net, useNet } from './net';
import { native } from './platform';
import { Home } from './screens/Home';
import { NoMap } from './screens/NoMap';
import { play } from './screens/Where';
import { CookieConsent } from './ui/cookieConsent';
import { Toasts, tellProblem } from './ui/kit';
import { part } from './update';

// The map is most of the download, so the first screen does not wait for it.
let game: Promise<typeof import('./screens/Game')> | undefined;
const loadGame = () => (game ??= part(() => import('./screens/Game'))());
const Game = lazy(loadGame);

const codeIn = (path: string) => {
  const code = cleanCode(path);
  return isCode(code) ? code : null;
};

export function App() {
  const { state } = useNet();
  const settings = state?.game.settings;
  // In a house nobody needs a map, so there is no need to ask.
  const blind = !!settings && !settings.indoors && !canDraw();
  const inside = blind && state!.you.host && state!.game.phase === 'lobby' && !state!.game.practice;
  useEffect(() => {
    if (inside) play(settings!, true);
  }, [inside]);

  useEffect(() => {
    const go = () => net.visit(codeIn(location.pathname.slice(1)));
    go();
    // In a browser, going back means the same as in the app. It has left the address already, so put that back.
    const popped = () => {
      const { code } = net.get();
      if (goBack()) return holdPlace(code ? `/${code}` : '/');
      // Only the place that was held is gone, and nobody would see that. They want to go further back.
      if (codeIn(location.pathname.slice(1)) === code && !history.state?.held) return history.back();
      go();
    };
    window.addEventListener('popstate', popped);
    const idle = setTimeout(loadGame, 1500);
    const offError = net.onError(tellProblem);
    let offBack = () => {};
    if (native) {
      void part(() => import('@capacitor/app'))().then(async ({ App: Shell }) => {
        // A join link tapped in a chat, with the app installed.
        const open = await Shell.addListener('appUrlOpen', ({ url }) => {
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
      offBack();
    };
  }, []);

  useEffect(() => {
    if (!state) locator.stop();
  }, [!state]);

  return (
    <>
      {/* Not over a game, where it would be in the way. */}
      <CookieConsent onAccept={loadAnalytics} later={!!state} />
      {inside ? <div className="loading">Loading the game</div> : blind ? <main className="broken"><NoMap onLeave={() => net.leave()} /></main> : state ? (
        <Suspense fallback={<div className="loading">{settings?.indoors ? 'Loading the game' : 'Loading the map'}</div>}>
          <Game key={state.game.code} state={state} />
        </Suspense>
      ) : <Home />}
      <Toasts />
    </>
  );
}
