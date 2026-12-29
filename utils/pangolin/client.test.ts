import {
  detectPangolin,
  exchangeForCookie,
  parsePortalUrl,
  pollPairing,
} from "./client";

const GUID = "0f8c6c7a-1b2d-4e3f-9a8b-7c6d5e4f3a2b";
const GATE = "https://gate.example.com";
const SERVER = "https://fin.example.com";
const PORTAL = `${GATE}/auth/resource/${GUID}?redirect=x`;
const challenge = { endpoint: GATE, resourceId: GUID, serverUrl: SERVER };

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const realFetch = global.fetch;
beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});
beforeEach(() => fetchMock.mockReset());
afterAll(() => {
  global.fetch = realFetch;
});

const answer = (
  status: number,
  headers: Record<string, string> = {},
  body = "",
) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => body,
    json: async () => JSON.parse(body),
  }) as Response;

const sentTo = (call: number) => fetchMock.mock.calls[call][0];
const headersOf = (call: number) =>
  fetchMock.mock.calls[call][1].headers as Record<string, string>;

describe("parsePortalUrl", () => {
  test("reads the sign-in page's address", () => {
    expect(parsePortalUrl(PORTAL, SERVER)).toEqual(challenge);
  });

  test.each([`${SERVER}/web/index.html`, `${GATE}/auth/login`, ""])(
    "ignores %p",
    (url) => expect(parsePortalUrl(url, SERVER)).toBeNull(),
  );
});

describe("detectPangolin", () => {
  test("names the app, since Pangolin gives OkHttp a 401 and no redirect", async () => {
    fetchMock.mockImplementation(async (_url, init) =>
      /^okhttp|^$/.test(
        (init.headers as Record<string, string>)["User-Agent"] ?? "",
      )
        ? answer(401)
        : answer(302, { location: PORTAL }),
    );
    expect(await detectPangolin("fin.example.com/")).toEqual(challenge);
  });

  test("keeps a typed scheme and follows http to https", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(301, { location: `${SERVER}/` }))
      .mockResolvedValueOnce(answer(302, { location: PORTAL }));
    expect(await detectPangolin("http://fin.example.com")).toEqual({
      ...challenge,
      serverUrl: "http://fin.example.com",
    });
  });

  test("tries http when https does not answer", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("refused"))
      .mockResolvedValueOnce(answer(200));
    expect(await detectPangolin("fin.example.com")).toBeNull();
    expect(sentTo(1)).toBe("http://fin.example.com");
  });
});

describe("pollPairing", () => {
  test.each([
    [{ data: { token: "u" } }, { status: "approved", userToken: "u" }],
    [{ data: {}, message: "Code expired" }, { status: "expired" }],
    [{ data: {}, message: "Code not found" }, { status: "expired" }],
    [{ data: {}, message: "Not yet verified" }, { status: "pending" }],
  ])("reads %j", async (body, expected) => {
    fetchMock.mockResolvedValue(answer(200, {}, JSON.stringify(body)));
    expect(await pollPairing(GATE, "ABCD-1234")).toEqual(expected);
  });
});

describe("exchangeForCookie", () => {
  const ticket = `${SERVER}/?a=1&resource_session_request_param=t`;
  const redeemed = answer(302, {
    "set-cookie": "p_session_token_s.1700=secret; HttpOnly; Path=/",
  });

  test.each([
    ["a redirect", answer(307, { location: ticket })],
    [
      "the page's data",
      answer(200, {}, `{"digest":"NEXT_REDIRECT;replace;${ticket};307;"}`),
    ],
    [
      "escaped data",
      answer(
        200,
        {},
        `{\\"digest\\":\\"NEXT_REDIRECT;push;${ticket.replace("&", "\\u0026")};307;\\"}`,
      ),
    ],
    [
      "a refresh tag",
      answer(
        200,
        {},
        `<meta id="__next-page-redirect" http-equiv="refresh" content="1;url=${ticket.replace("&", "&amp;")}"/>`,
      ),
    ],
  ])("finds the ticket in %s", async (_name, page) => {
    fetchMock.mockResolvedValueOnce(page).mockResolvedValueOnce(redeemed);
    expect(await exchangeForCookie(challenge, "user")).toEqual({
      name: "p_session_token_s.1700",
      value: "secret",
    });
    expect(sentTo(1)).toBe(ticket);
    // The user's sign-in stays with Pangolin.
    expect(headersOf(0).Cookie).toBe("p_session_token=user");
    expect(headersOf(1).Cookie).toBeUndefined();
  });

  test("does not follow a ticket to another host", async () => {
    fetchMock.mockResolvedValueOnce(
      answer(307, { location: "https://evil.example/?t=1" }),
    );
    expect(await exchangeForCookie(challenge, "user")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("answers null for a sign-in page and throws when Pangolin is down", async () => {
    fetchMock.mockResolvedValueOnce(answer(200, {}, "<form>sign in</form>"));
    expect(await exchangeForCookie(challenge, "user")).toBeNull();
    fetchMock.mockResolvedValueOnce(answer(502));
    await expect(exchangeForCookie(challenge, "user")).rejects.toThrow("502");
  });
});
