// The end of an address the router asks for data at, as Next's own router writes it: `_rsc`, with a
// short hash of the headers that change the answer, so that a CDN keeps one answer for each.
// Next's server works it out too, and sends a request with another hash on to the right address.
const NAMES = ['next-router-prefetch', 'next-router-segment-prefetch', 'next-router-state-tree', 'next-url'];

export async function markedSearch(search, headers, hexHash) {
  const pairs = search.slice(1).split('&').filter((pair) => pair && !pair.startsWith('_rsc='));
  return [...pairs, NAMES.some((name) => headers[name]) ? `_rsc=${await hashOf(headers, hexHash)}` : '_rsc'].join('&');
}

async function hashOf(headers, hexHash) {
  const text = NAMES.map((name) => headers[name] ?? 0).join();
  if (!crypto.subtle) return hexHash(text); // The site isn't on HTTPS.
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...hash.subarray(0, 12))).replaceAll('+', '-').replaceAll('/', '_');
}
