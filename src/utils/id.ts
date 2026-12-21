/** FNV-1a 32-bit hash. */
function fnv1a(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Short, stable, non-cryptographic id (two independent 32-bit hashes). */
export function hashString(input: string): string {
  return fnv1a(input, 0x811c9dc5).toString(36) + fnv1a(input, 0x01000193).toString(36);
}

const TRACKING_PARAMS = /^(utm_|fbclid|gclid|mc_|ref$|ref_|cmpid|ocid|oc$)/i;

export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key);
    }
    u.hostname = u.hostname.toLowerCase();
    return u.toString().replace(/\/$/, '');
  } catch {
    return url.trim();
  }
}

export function newId(prefix = 'id'): string {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${rnd}`;
}
