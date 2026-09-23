// Pangolin (fosrl/pangolin) tunnel sessions.
//
// A proxied server answers unauthenticated requests with a redirect to the
// Pangolin portal. Pairing the device via device-web-auth yields a user
// session, which is exchanged for a long-lived resource session cookie.

const CSRF_HEADER = { "x-csrf-token": "x-csrf-protection" };

// Portal redirect path, e.g. /auth/resource/<guid>
export const PORTAL_PATH_RE = /^\/auth\/resource\/([0-9a-f-]{36})/i;

// Give up on a probe rather than hanging the login screen.
const PROBE_TIMEOUT_MS = 10_000;

export interface PangolinChallenge {
  /** Dashboard origin, e.g. https://pangolin.example.com */
  endpoint: string;
  resourceGuid: string;
  /** Proxied server the challenge was detected for. */
  serverUrl: string;
}

export interface DevicePairing {
  code: string;
  expiresInSeconds: number;
}

export type PollResult =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "verified"; token: string };

export interface ResourceCookie {
  name: string;
  value: string;
}

let cachedResourceCookie: ResourceCookie | null = null;

/** Last resource cookie. Native players bypass the XHR jar and need it explicitly. */
export function getCachedResourceCookie(): ResourceCookie | null {
  return cachedResourceCookie;
}

/** Prime the cache from persisted state on app start. */
export function setCachedResourceCookie(cookie: ResourceCookie | null): void {
  cachedResourceCookie = cookie;
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Detect a portal in front of `serverUrl`. Null when the server answers directly. */
export async function detectChallenge(
  serverUrl: string,
): Promise<PangolinChallenge | null> {
  const res = await fetchWithTimeout(serverUrl);
  const finalUrl = new URL(res.url);
  const match = finalUrl.pathname.match(PORTAL_PATH_RE);
  if (!match) return null;
  return { endpoint: finalUrl.origin, resourceGuid: match[1], serverUrl };
}

/**
 * Probe for a portal when a URL fails the Jellyfin check. A typed scheme is
 * trusted as-is, matching checkJellyfinServer; schemeless input probes https
 * first, then http.
 */
export async function detectChallengeForHost(
  input: string,
): Promise<PangolinChallenge | null> {
  const trimmed = input.trim();
  const typedScheme = /^(https?):\/\//i.exec(trimmed)?.[1]?.toLowerCase();
  const host = trimmed.replace(/^https?:\/\//i, "");
  const protocols = typedScheme ? [typedScheme] : ["https", "http"];
  for (const protocol of protocols) {
    try {
      const challenge = await detectChallenge(`${protocol}://${host}`);
      if (challenge) return challenge;
    } catch {}
  }
  return null;
}

/**
 * Request a pairing code, claimed by the user at
 * `${endpoint}/auth/login/device?code=<code>`.
 */
export async function startDeviceAuth(
  endpoint: string,
  applicationName: string,
  deviceName?: string,
): Promise<DevicePairing> {
  const res = await fetch(`${endpoint}/api/v1/auth/device-web-auth/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...CSRF_HEADER },
    body: JSON.stringify({ applicationName, deviceName }),
  });
  if (!res.ok) throw new Error(`device auth start failed (${res.status})`);
  const json = await res.json();
  return {
    code: json.data.code,
    expiresInSeconds: json.data.expiresInSeconds,
  };
}

/** Poll a code. Transport errors read as pending so a blip doesn't kill the flow. */
export async function pollDeviceAuth(
  endpoint: string,
  code: string,
): Promise<PollResult> {
  const res = await fetch(
    `${endpoint}/api/v1/auth/device-web-auth/poll/${encodeURIComponent(code)}`,
  );
  if (!res.ok) return { status: "pending" };
  const json = await res.json();
  if (json.data?.token) return { status: "verified", token: json.data.token };
  if (/expired/i.test(json.message ?? "")) return { status: "expired" };
  return { status: "pending" };
}

/** Approve a code shown on another device. Two posts, mirroring the web form. */
export async function approveDeviceCode(
  endpoint: string,
  userToken: string,
  code: string,
): Promise<void> {
  const normalized = code.replace(/-/g, "").toUpperCase();
  for (const verify of [false, true]) {
    const res = await fetch(`${endpoint}/api/v1/auth/device-web-auth/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `p_session_token=${userToken}`,
        ...CSRF_HEADER,
      },
      body: JSON.stringify({ code: normalized, verify }),
    });
    if (!res.ok) throw new Error(`device approval failed (${res.status})`);
  }
}

/** Validate a stored user session token. */
export async function validateUserSession(
  endpoint: string,
  userToken: string,
): Promise<boolean> {
  const res = await fetch(`${endpoint}/api/v1/user`, {
    headers: { Cookie: `p_session_token=${userToken}` },
  });
  return res.ok;
}

// The portal streams its redirect inside the Next.js RSC payload rather than as
// an HTTP 302, so the exchange URL has to be scraped out of the body. Exposing
// get-exchange-token on the external API would make this unnecessary.
const NEXT_REDIRECT_RE = /NEXT_REDIRECT;replace;(https?:\/\/[^;"\\]+)/;

/**
 * Exchange a user session for a resource session on one proxied server. The
 * cookie lands in the native HTTP stack, so later fetch/axios calls pass the
 * tunnel; it is also returned for callers that must set it by hand.
 */
export async function establishResourceSession(
  challenge: PangolinChallenge,
  userToken: string,
  serverUrl: string,
): Promise<ResourceCookie | null> {
  const portalUrl =
    `${challenge.endpoint}/auth/resource/${challenge.resourceGuid}` +
    `?redirect=${encodeURIComponent(serverUrl)}`;
  const res = await fetch(portalUrl, {
    headers: { Cookie: `p_session_token=${userToken}` },
  });

  // Portal may also answer with a real redirect; handle both shapes.
  const finalUrl = new URL(res.url);
  const redeemUrl = finalUrl.searchParams.has("resource_session_request_param")
    ? res.url
    : ((await res.text()).match(NEXT_REDIRECT_RE)?.[1] ?? null);
  if (!redeemUrl) return null;

  // Request token is single-use and expires in 30s, so redeem immediately.
  // Manual redirect exposes the 302's Set-Cookie; the jar still persists it to
  // the shared WebView store for the XHR and image stacks.
  const redeemed = await fetch(redeemUrl, { redirect: "manual" });
  const match = redeemed.headers
    .get("set-cookie")
    ?.match(/(p_session_token[^=\s]*)=([^;,\s]+)/);
  if (!match) return null;

  cachedResourceCookie = { name: match[1], value: match[2] };
  return cachedResourceCookie;
}
