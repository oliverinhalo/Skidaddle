let can: boolean | undefined;

/** Whether this browser can draw the map at all. Lockdown Mode on an iPhone turns that off, and so do some private browsers. */
export function canDraw(): boolean {
  if (can === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2');
    can = !!gl;
    // Phones allow only a few at once.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return can;
}
