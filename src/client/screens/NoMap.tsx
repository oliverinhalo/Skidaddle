import { isIOS, native } from '../platform';

/** For a browser that cannot draw the map. Only a game in a house goes without one, so this offers that, and says what may help. */
export function NoMap({ onIndoors, onJoin, onLeave }: { onIndoors?: () => void; onJoin?: () => void; onLeave?: () => void }) {
  return (
    <section className="no-map" role="alert">
      <h2>No map in this {native ? 'app' : 'browser'}</h2>
      <p>Outdoors the game is played on a map, which needs WebGL, and that is missing here. {onIndoors ? 'You can still play indoors.' : !isIOS && 'Try another browser, or another phone.'}</p>
      {isIOS && <p>{native
        ? <>If your iPhone is in Lockdown Mode, that is why. Under <b>Settings, Privacy &amp; Security, Lockdown Mode, Customize Web Sites</b> you can turn it off for this app only.</>
        : <>If your iPhone is in Lockdown Mode, that is why. In Safari’s page menu, under <b>Website Settings</b>, you can turn it off for this website only.</>}</p>}
      {onIndoors && <button type="button" className="slab go" onClick={onIndoors}>Play indoors</button>}
      {onJoin && <button type="button" className="slab" onClick={onJoin}>Join a game</button>}
      {onIndoors ? <button type="button" className="text-button" onClick={() => location.reload()}>Look for the map again</button>
        : <button type="button" className="slab go" onClick={() => location.reload()}>Try again</button>}
      {onLeave && <button type="button" className="slab ink" onClick={onLeave}>Leave game</button>}
    </section>
  );
}
