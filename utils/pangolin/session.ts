import {
  establishResourceSession,
  type ResourceCookie,
  setCachedResourceCookie,
} from "./index";
import {
  getPangolinSession,
  type StoredPangolinSession,
  savePangolinSession,
} from "./store";

/** Re-exchange a stored pairing for a fresh resource cookie and persist it. */
export async function refreshResourceSession(
  serverUrl: string,
  stored: StoredPangolinSession,
): Promise<ResourceCookie | null> {
  const cookie = await establishResourceSession(
    { endpoint: stored.endpoint, resourceGuid: stored.resourceGuid, serverUrl },
    stored.userToken,
    serverUrl,
  ).catch(() => null);
  if (!cookie) return null;
  await savePangolinSession(serverUrl, { ...stored, resourceCookie: cookie });
  return cookie;
}

/** On app start: reuse the stored cookie, or exchange for a new one. */
export async function restoreResourceSession(serverUrl: string): Promise<void> {
  const stored = await getPangolinSession(serverUrl);
  if (!stored) return;
  if (stored.resourceCookie) setCachedResourceCookie(stored.resourceCookie);
  else await refreshResourceSession(serverUrl, stored);
}
