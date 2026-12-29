import * as SecureStore from "expo-secure-store";
import {
  bumpCustomHeadersVersion,
  encodeStorageKey,
  WRITE_OPTIONS,
} from "@/utils/customHeaders/secureValues";
import {
  PANGOLIN_USER_AGENT,
  type PangolinChallenge,
  type PangolinCookie,
} from "./client";

export interface PangolinSession extends Omit<PangolinChallenge, "serverUrl"> {
  /** Renews the cookie until the user's sign-in ends. */
  userToken: string;
  cookie: PangolinCookie;
}

const storageKey = (serverUrl: string) =>
  `pangolin_${encodeStorageKey(serverUrl)}`;

export function getPangolinSession(serverUrl: string): PangolinSession | null {
  const stored = SecureStore.getItem(storageKey(serverUrl));
  return stored ? JSON.parse(stored) : null;
}

export function savePangolinSession(
  serverUrl: string,
  session: PangolinSession,
): void {
  SecureStore.setItem(
    storageKey(serverUrl),
    JSON.stringify(session),
    WRITE_OPTIONS,
  );
  bumpCustomHeadersVersion();
}

export async function deletePangolinSession(serverUrl: string): Promise<void> {
  await SecureStore.deleteItemAsync(storageKey(serverUrl));
}

/** The headers that open a paired server. Empty for any other. */
export function getPangolinHeaders(serverUrl: string): Record<string, string> {
  const cookie = getPangolinSession(serverUrl)?.cookie;
  if (!cookie) return {};
  return {
    Cookie: `${cookie.name}=${cookie.value}`,
    // Without it an ended cookie answers 401, which signs the user out of
    // Jellyfin.
    "User-Agent": PANGOLIN_USER_AGENT,
  };
}
