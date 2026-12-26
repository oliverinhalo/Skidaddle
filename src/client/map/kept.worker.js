// Gets a tile from the phone if it is kept there, and otherwise as before. The map library runs this in its own
// worker, so that a tile need not wait for the page to finish drawing. Until it has, kept.ts does the same.
addProtocol('kept', async (asked, { signal }) => {
  const url = asked.url.replace('kept:', 'https:');
  const res = (await self.caches?.match(url, { cacheName: 'map' }).catch(() => undefined)) ?? (await fetch(url, { signal }));
  if (!res.ok) throw Object.assign(new Error(`${res.status} for ${url}`), { status: res.status });
  return { data: await res.arrayBuffer() };
});
