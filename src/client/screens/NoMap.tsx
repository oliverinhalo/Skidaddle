import { isIOS, native } from '../platform';

/** For a browser that cannot draw the map. There is no game without one, so this says what may help. */
export function NoMap({ onLeave }: { onLeave?: () => void }) {
  return (
    <section className="no-map" role="alert">
      <h2>No map in this {native ? 'app' : 'browser'}</h2>
      <p>The game is played on a map, and it needs WebGL, which is missing here.{!isIOS && ' Try another browser, or another phone.'}</p>
      {isIOS && <p>{native
        ? <>If your iPhone is in Lockdown Mode, that is why. Under <b>Settings, Privacy &amp; Security, Lockdown Mode, Customize Web Sites</b> you can turn it off for this app only.</>
        : <>If your iPhone is in Lockdown Mode, that is why. In Safari’s page menu, under <b>Website Settings</b>, you can turn it off for this website only.</>}</p>}
      <button type="button" className="slab go" onClick={() => location.reload()}>Try again</button>
      {onLeave && <button type="button" className="slab ink" onClick={onLeave}>Leave game</button>}
    </section>
  );
}
