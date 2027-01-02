import { SERVER } from './platform';

/** Where to point the map before anyone has shared a location. */
export async function roughly(): Promise<{ lat: number; lng: number } | null> {
  try {
    const at = (await (await fetch(`${SERVER}/api/where`)).json()) as { lat?: number; lng?: number };
    return at.lat !== undefined && at.lng !== undefined ? { lat: at.lat, lng: at.lng } : null;
  } catch {
    return null;
  }
}
