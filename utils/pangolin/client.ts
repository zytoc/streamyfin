import { Platform } from "react-native";
import { PANGOLIN_REQUEST_TIMEOUT_MS } from "@/constants/Pangolin";
import { APP_VERSION } from "@/utils/version";

const PORTAL_PATH = /^\/auth\/resource\/([0-9a-f-]{36})(?:\/|$)/i;
const MAX_REDIRECTS = 5;

/**
 * Pangolin answers the names of HTTP libraries, OkHttp's included, with a bare
 * 401 instead of a redirect to its sign-in page.
 */
export const PANGOLIN_USER_AGENT = `Streamyfin/${APP_VERSION} (${Platform.OS})`;

/** A server that asks for a Pangolin sign-in. */
export interface PangolinChallenge {
  /** Pangolin's own address, without a path. */
  endpoint: string;
  resourceId: string;
  /** The Jellyfin server behind it. */
  serverUrl: string;
}

export interface PangolinCookie {
  name: string;
  value: string;
}

export type PollResult =
  { status: "pending" | "expired" } | { status: "approved"; userToken: string };

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), PANGOLIN_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      headers: { "User-Agent": PANGOLIN_USER_AGENT, ...init.headers },
      // Cookies are sent by hand, and redirects can lead to another host.
      credentials: "omit",
      redirect: "manual",
      signal: abort.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

const userCookie = (userToken: string) => ({
  Cookie: `p_session_token=${userToken}`,
});

/** Reads a sign-in page address. Null for any other address. */
export function parsePortalUrl(
  url: string,
  serverUrl: string,
): PangolinChallenge | null {
  try {
    const { origin, pathname } = new URL(url);
    const resourceId = PORTAL_PATH.exec(pathname)?.[1];
    return resourceId ? { endpoint: origin, resourceId, serverUrl } : null;
  } catch {
    return null;
  }
}

async function probe(serverUrl: string): Promise<PangolinChallenge | null> {
  let url = serverUrl;
  for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
    const response = await request(url, { headers: { Accept: "text/html" } });
    const location = response.headers.get("location");
    if (!location) return null;
    url = new URL(location, url).href;
    const challenge = parsePortalUrl(url, serverUrl);
    if (challenge) return challenge;
  }
  return null;
}

/**
 * Checks a typed address for a Pangolin sign-in. Without a scheme, https goes
 * first, as in `checkJellyfinServer`.
 */
export async function detectPangolin(
  input: string,
): Promise<PangolinChallenge | null> {
  const address = input.trim().replace(/\/$/, "");
  const scheme = /^(https?):\/\//i.exec(address)?.[1]?.toLowerCase();
  const host = address.replace(/^https?:\/\//i, "");
  for (const protocol of scheme ? [scheme] : ["https", "http"]) {
    try {
      return await probe(`${protocol}://${host}`);
    } catch {
      // No answer: the next protocol may give one.
    }
  }
  return null;
}

/** Asks for a code the user approves in a browser. */
export async function startPairing(
  endpoint: string,
  deviceName: string,
): Promise<string> {
  const response = await request(
    `${endpoint}/api/v1/auth/device-web-auth/start`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": "x-csrf-protection",
      },
      body: JSON.stringify({ applicationName: "Streamyfin", deviceName }),
    },
  );
  if (!response.ok) throw new Error(`Pangolin answered ${response.status}`);
  return (await response.json()).data.code;
}

export const approvalUrl = (endpoint: string, code: string) =>
  `${endpoint}/auth/login/device?code=${encodeURIComponent(code)}`;

export async function pollPairing(
  endpoint: string,
  code: string,
): Promise<PollResult> {
  const response = await request(
    `${endpoint}/api/v1/auth/device-web-auth/poll/${encodeURIComponent(code)}`,
  );
  if (!response.ok) return { status: "pending" };
  const { data, message } = await response.json();
  if (data?.token) return { status: "approved", userToken: data.token };
  // Only the message tells these apart. Old codes are "not found".
  return /expired|not found/i.test(message ?? "")
    ? { status: "expired" }
    : { status: "pending" };
}

/**
 * Where the sign-in page sends the browser. Next.js usually writes this in the
 * page instead of answering with a redirect.
 */
function findRedirect(page: Response, body: string): string | null {
  const target =
    page.headers.get("location") ??
    /NEXT_REDIRECT;\w+;(https?:\/\/[^;"\\<]+(?:\\u0026[^;"\\<]+)*)/.exec(
      body,
    )?.[1] ??
    /__next-page-redirect[^>]*url=([^"]+)"/.exec(body)?.[1];
  return target?.replace(/\\u0026|&amp;/g, "&") ?? null;
}

/**
 * Exchanges a user's sign-in for the cookie that opens one server. Pangolin has
 * no API for it, so this reads the sign-in page.
 *
 * @returns null when Pangolin refuses, because the sign-in ended or the account
 * may not open the server.
 * @throws when Pangolin cannot be reached.
 */
export async function exchangeForCookie(
  { endpoint, resourceId, serverUrl }: PangolinChallenge,
  userToken: string,
): Promise<PangolinCookie | null> {
  const page = await request(
    `${endpoint}/auth/resource/${resourceId}?redirect=${encodeURIComponent(serverUrl)}`,
    { headers: { Accept: "text/html", ...userCookie(userToken) } },
  );
  if (page.status === 429 || page.status >= 500) {
    throw new Error(`Pangolin answered ${page.status}`);
  }

  // The ticket works once, for 30 seconds, and only at the server itself.
  const redirect = findRedirect(page, await page.text());
  if (!redirect) return null;
  const ticket = new URL(redirect, endpoint);
  if (ticket.host !== new URL(serverUrl).host || !ticket.search) return null;

  const redeemed = await request(ticket.href, {
    headers: { Accept: "text/html" },
  });
  const match = /(p_session_token[^=\s;,]*)=([^;,\s]+)/.exec(
    redeemed.headers.get("set-cookie") ?? "",
  );
  return match && { name: match[1], value: match[2] };
}
