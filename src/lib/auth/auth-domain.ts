const FIRST_PARTY_AUTH_DOMAINS = new Set(['postdiao.web.app', 'postdiao.firebaseapp.com']);
const FIREBASE_HOSTING_PREVIEW_DOMAIN = /^postdiao--[a-z0-9-]+\.web\.app$/i;

/** Use the current Firebase Hosting origin for redirect auth so the callback
 * returns to the same origin as the app, including isolated preview channels.
 */
export function resolvePostDiaoAuthDomain(hostname: string, fallback: string): string {
  const normalizedHost = hostname.toLowerCase();
  if (FIRST_PARTY_AUTH_DOMAINS.has(normalizedHost) || FIREBASE_HOSTING_PREVIEW_DOMAIN.test(normalizedHost)) {
    return normalizedHost;
  }
  return fallback;
}
