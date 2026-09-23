import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  approveDeviceCode,
  detectChallengeForHost,
  establishResourceSession,
  getCachedResourceCookie,
  pollDeviceAuth,
} from "./index";

// --- fetch stub ------------------------------------------------------------

interface FetchCall {
  url: string;
  init?: RequestInit;
}

let fetchCalls: FetchCall[] = [];
let fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

const realFetch = globalThis.fetch;
globalThis.fetch = ((url: string, init?: RequestInit) => {
  fetchCalls.push({ url, init });
  return fetchImpl(url, init);
}) as typeof fetch;

afterAll(() => {
  globalThis.fetch = realFetch;
});

/** A response as the native stack reports it after following redirects:
 * `url` is where the request ended up. */
const response = (opts: {
  url: string;
  ok?: boolean;
  status?: number;
  body?: unknown;
  text?: string;
  headers?: Record<string, string>;
}): Response =>
  ({
    url: opts.url,
    ok: opts.ok ?? true,
    status: opts.status ?? 200,
    json: async () => opts.body ?? {},
    text: async () => opts.text ?? "",
    headers: {
      get: (name: string) => opts.headers?.[name.toLowerCase()] ?? null,
    },
  }) as unknown as Response;

const networkError = () =>
  Promise.reject(new TypeError("Network request failed"));

const headerOf = (call: FetchCall, name: string): string | undefined =>
  ((call.init?.headers ?? {}) as Record<string, string>)[name];

const PORTAL = "https://pangolin.example.com";
const GUID = "0f8c6c7a-1b2d-4e3f-9a8b-7c6d5e4f3a2b";
const SERVER = "https://fin.example.com";

/** A server behind Pangolin: every request lands on the portal. */
const portalRedirect = (url: string) =>
  response({
    url: `${PORTAL}/auth/resource/${GUID}?redirect=${encodeURIComponent(url)}`,
  });

beforeEach(() => {
  fetchCalls = [];
  fetchImpl = networkError;
});

// --- detectChallengeForHost ------------------------------------------------

describe("detectChallengeForHost", () => {
  test("a portal redirect yields the endpoint, resource and server", async () => {
    fetchImpl = async (url) => portalRedirect(url);

    const challenge = await detectChallengeForHost("fin.example.com");

    expect(challenge).toEqual({
      endpoint: PORTAL,
      resourceGuid: GUID,
      serverUrl: SERVER,
    });
  });

  test("a server that answers directly is not a challenge", async () => {
    fetchImpl = async (url) => response({ url: `${url}/web/` });

    expect(await detectChallengeForHost("fin.example.com")).toBeNull();
  });

  test("schemeless input probes https first, then http", async () => {
    fetchImpl = async (url) =>
      url.startsWith("https://") ? networkError() : portalRedirect(url);

    const challenge = await detectChallengeForHost("fin.example.com");

    expect(fetchCalls.map((c) => c.url)).toEqual([
      "https://fin.example.com",
      "http://fin.example.com",
    ]);
    expect(challenge?.serverUrl).toBe("http://fin.example.com");
  });

  test("a typed http:// is trusted as-is, no https probe is made", async () => {
    fetchImpl = async (url) => portalRedirect(url);

    await detectChallengeForHost("http://192.168.1.10:8096");

    expect(fetchCalls.map((c) => c.url)).toEqual(["http://192.168.1.10:8096"]);
  });

  test("a typed https:// is never downgraded to http", async () => {
    fetchImpl = networkError;

    expect(await detectChallengeForHost("https://fin.example.com")).toBeNull();
    expect(fetchCalls.map((c) => c.url)).toEqual(["https://fin.example.com"]);
  });

  test("unreachable on every scheme is null, not an error", async () => {
    expect(await detectChallengeForHost("nowhere.example")).toBeNull();
  });
});

// --- pollDeviceAuth ---------------------------------------------------------

describe("pollDeviceAuth", () => {
  const poll = () => pollDeviceAuth(PORTAL, "ABCD-1234");

  test("a token means the user approved the code", async () => {
    fetchImpl = async (url) =>
      response({ url, body: { data: { token: "session-token" } } });

    expect(await poll()).toEqual({
      status: "verified",
      token: "session-token",
    });
    expect(fetchCalls[0].url).toBe(
      `${PORTAL}/api/v1/auth/device-web-auth/poll/ABCD-1234`,
    );
  });

  test("an expired code is reported so the UI can offer a new one", async () => {
    fetchImpl = async (url) =>
      response({ url, body: { data: null, message: "Code has expired" } });

    expect(await poll()).toEqual({ status: "expired" });
  });

  test("not yet claimed is pending", async () => {
    fetchImpl = async (url) => response({ url, body: { data: null } });

    expect(await poll()).toEqual({ status: "pending" });
  });

  test("a transport or server error reads as pending, not as failure", async () => {
    fetchImpl = async (url) => response({ url, ok: false, status: 503 });

    expect(await poll()).toEqual({ status: "pending" });
  });
});

// --- approveDeviceCode ------------------------------------------------------

describe("approveDeviceCode", () => {
  test("mirrors the web form: verify then confirm, with the session cookie", async () => {
    fetchImpl = async (url) => response({ url });

    await approveDeviceCode(PORTAL, "user-token", "abcd-1234");

    expect(fetchCalls).toHaveLength(2);
    for (const call of fetchCalls) {
      expect(call.url).toBe(`${PORTAL}/api/v1/auth/device-web-auth/verify`);
      expect(call.init?.method).toBe("POST");
      expect(headerOf(call, "Cookie")).toBe("p_session_token=user-token");
    }
    expect(JSON.parse(fetchCalls[0].init?.body as string)).toEqual({
      code: "ABCD1234",
      verify: false,
    });
    expect(JSON.parse(fetchCalls[1].init?.body as string)).toEqual({
      code: "ABCD1234",
      verify: true,
    });
  });

  test("a rejected code throws instead of pretending it was approved", async () => {
    fetchImpl = async (url) => response({ url, ok: false, status: 400 });

    await expect(
      approveDeviceCode(PORTAL, "user-token", "ABCD-1234"),
    ).rejects.toThrow("device approval failed (400)");
    expect(fetchCalls).toHaveLength(1);
  });
});

// --- establishResourceSession -----------------------------------------------

describe("establishResourceSession", () => {
  const challenge = { endpoint: PORTAL, resourceGuid: GUID, serverUrl: SERVER };
  const redeemUrl = `${SERVER}/?resource_session_request_param=one-shot-token`;
  const setCookie = "p_session_token_abc=resource-secret; Path=/; HttpOnly";

  test("a real 302 from the portal is followed and the cookie kept", async () => {
    fetchImpl = async (url) =>
      url.startsWith(PORTAL)
        ? response({ url: redeemUrl })
        : response({ url, status: 302, headers: { "set-cookie": setCookie } });

    const cookie = await establishResourceSession(
      challenge,
      "user-token",
      SERVER,
    );

    expect(cookie).toEqual({
      name: "p_session_token_abc",
      value: "resource-secret",
    });
    expect(getCachedResourceCookie()).toEqual(cookie);

    const [portalCall, redeemCall] = fetchCalls;
    expect(portalCall.url).toBe(
      `${PORTAL}/auth/resource/${GUID}?redirect=${encodeURIComponent(SERVER)}`,
    );
    expect(headerOf(portalCall, "Cookie")).toBe("p_session_token=user-token");
    // Manual redirect handling is what exposes the 302's Set-Cookie.
    expect(redeemCall.url).toBe(redeemUrl);
    expect(redeemCall.init?.redirect).toBe("manual");
  });

  test("a redirect streamed inside the Next.js RSC payload is scraped", async () => {
    fetchImpl = async (url) =>
      url.startsWith(PORTAL)
        ? response({
            url,
            text: `0:["$@1",["x"]]\n1:E{"digest":"NEXT_REDIRECT;replace;${redeemUrl};307;"}\n`,
          })
        : response({ url, status: 302, headers: { "set-cookie": setCookie } });

    const cookie = await establishResourceSession(
      challenge,
      "user-token",
      SERVER,
    );

    expect(cookie?.value).toBe("resource-secret");
    expect(fetchCalls[1].url).toBe(redeemUrl);
  });

  test("a portal that issues no redirect yields null and makes no redeem call", async () => {
    fetchImpl = async (url) => response({ url, text: "<html>login</html>" });

    expect(
      await establishResourceSession(challenge, "user-token", SERVER),
    ).toBeNull();
    expect(fetchCalls).toHaveLength(1);
  });

  test("a redeem that sets no session cookie yields null", async () => {
    fetchImpl = async (url) =>
      url.startsWith(PORTAL)
        ? response({ url: redeemUrl })
        : response({ url, status: 302 });

    expect(
      await establishResourceSession(challenge, "user-token", SERVER),
    ).toBeNull();
  });
});
