import * as SecureStore from "expo-secure-store";

const PANGOLIN_KEY_PREFIX = "pangolin_";

/** Persisted Pangolin state for one Jellyfin server. */
export interface StoredPangolinSession {
  /** Dashboard origin, e.g. https://pangolin.example.com */
  endpoint: string;
  resourceGuid: string;
  /** Device-web-auth user session token. */
  userToken: string;
  /** Last resource cookie, for native player headers. */
  resourceCookie?: { name: string; value: string };
  savedAt: number;
}

// SecureStore keys allow only alphanumerics, '.', '-' and '_'.
function getKey(serverUrl: string): string {
  const encoded = btoa(serverUrl).replace(/[^a-zA-Z0-9]/g, "_");
  return `${PANGOLIN_KEY_PREFIX}${encoded}`;
}

export async function savePangolinSession(
  serverUrl: string,
  session: Omit<StoredPangolinSession, "savedAt">,
): Promise<void> {
  await SecureStore.setItemAsync(
    getKey(serverUrl),
    JSON.stringify({ ...session, savedAt: Date.now() }),
  );
}

export async function getPangolinSession(
  serverUrl: string,
): Promise<StoredPangolinSession | null> {
  const stored = await SecureStore.getItemAsync(getKey(serverUrl));
  if (!stored) return null;
  try {
    return JSON.parse(stored) as StoredPangolinSession;
  } catch {
    return null;
  }
}

export async function deletePangolinSession(serverUrl: string): Promise<void> {
  await SecureStore.deleteItemAsync(getKey(serverUrl));
}
