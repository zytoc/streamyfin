import { Jellyfin } from "@jellyfin/sdk";
import type { InternalAxiosRequestConfig } from "axios";
import { PANGOLIN_REOPEN_DELAY_MS } from "@/constants/Pangolin";
import { router } from "@/test-utils/expoRouter";
import { clearSecureStore } from "@/test-utils/secureStore";
import {
  bumpCustomHeadersVersion,
  getIntegrationHeaders,
  getJellyfinHeaders,
  updateIntegrationHeaderConfig,
} from "@/utils/customHeaders";
import { createApiWithCustomHeaders } from "@/utils/jellyfin/createApi";
import { storage } from "@/utils/mmkv";
import {
  removeServerFromList,
  updateServerCustomHeaders,
} from "@/utils/secureCredentials";
import { exchangeForCookie } from "./client";
import { finishPairing } from "./pairing";
import { getPangolinSession, savePangolinSession } from "./store";

jest.mock("./client", () => ({
  ...jest.requireActual("./client"),
  exchangeForCookie: jest.fn(),
}));

const SERVER = "https://fin.example.com";
const PORTAL =
  "https://gate.example.com/auth/resource/0f8c6c7a-1b2d-4e3f-9a8b-7c6d5e4f3a2b";
const exchange = jest.mocked(exchangeForCookie);

const pair = (value: string) =>
  savePangolinSession(SERVER, {
    endpoint: "https://gate.example.com",
    resourceId: "0f8c6c7a-1b2d-4e3f-9a8b-7c6d5e4f3a2b",
    userToken: "user",
    cookie: { name: "p_session_token_s.1", value },
  });

/** A server that opens for the cookie `fresh`, and shows the sign-in page else. */
const connect = () => {
  const { axiosInstance } = createApiWithCustomHeaders(
    new Jellyfin({
      clientInfo: { name: "tests", version: "0" },
      deviceInfo: { name: "test", id: "1" },
    }),
    SERVER,
  );
  const sent: InternalAxiosRequestConfig[] = [];
  axiosInstance.defaults.adapter = async (config) => {
    sent.push(config);
    const open = config.headers.get("Cookie") === "p_session_token_s.1=fresh";
    return {
      data: open ? "items" : "<html>",
      status: 200,
      statusText: "OK",
      headers: {},
      config,
      request: { responseURL: open ? config.url : PORTAL },
    };
  };
  return { get: () => axiosInstance.get(`${SERVER}/Items`), sent };
};

let now = 1_000_000;
beforeEach(() => {
  clearSecureStore();
  storage.clearAll();
  bumpCustomHeadersVersion();
  exchange.mockReset();
  now += PANGOLIN_REOPEN_DELAY_MS * 2;
  jest.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  finishPairing(false);
  jest.mocked(Date.now).mockRestore();
});

test("sends the cookie and the app's name to a paired server only", () => {
  pair("fresh");
  expect(getJellyfinHeaders(SERVER)).toEqual({
    Cookie: "p_session_token_s.1=fresh",
    "User-Agent": expect.stringMatching(/^Streamyfin\//),
  });
  expect(getJellyfinHeaders("https://other.example.com")).toEqual({});
});

test("keeps the cookie from an integration that uses the Jellyfin headers", () => {
  updateServerCustomHeaders(SERVER, [
    { key: "X-Key", value: "mine", enabled: true },
  ]);
  storage.set("serverUrl", SERVER);
  pair("fresh");
  const seerr = "https://seerr.example.com";
  updateIntegrationHeaderConfig(
    "seerr",
    { source: "jellyfin", customHeaders: [] },
    seerr,
  );
  expect(getIntegrationHeaders("seerr", seerr)).toEqual({ "X-Key": "mine" });
});

test("renews an ended cookie once for requests that fail together", async () => {
  pair("ended");
  exchange.mockResolvedValue({ name: "p_session_token_s.1", value: "fresh" });
  const { get, sent } = connect();
  const answers = await Promise.all([get(), get()]);
  expect(answers.map(({ data }) => data)).toEqual(["items", "items"]);
  expect(exchange).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(4);
  expect(router.push).not.toHaveBeenCalled();
});

test("opens pairing once the sign-in has ended, and sends the request after it", async () => {
  pair("ended");
  exchange.mockResolvedValue(null);
  const answer = connect().get();
  await new Promise(setImmediate);
  expect(router.push).toHaveBeenCalledWith("/pangolin-pairing");
  pair("fresh");
  finishPairing(true);
  expect((await answer).data).toBe("items");
});

test("does not open pairing again right after it was closed", async () => {
  const { get } = connect();
  const answer = get();
  await new Promise(setImmediate);
  finishPairing(false);
  await expect(answer).rejects.toMatchObject({ code: "ERR_PANGOLIN" });
  await expect(get()).rejects.toMatchObject({ code: "ERR_PANGOLIN" });
  expect(router.push).toHaveBeenCalledTimes(1);
});

test("fails without pairing when Pangolin cannot be reached", async () => {
  pair("ended");
  exchange.mockRejectedValue(new Error("offline"));
  await expect(connect().get()).rejects.toMatchObject({ code: "ERR_PANGOLIN" });
  expect(router.push).not.toHaveBeenCalled();
});

test("forgets the pairing with the server", async () => {
  updateServerCustomHeaders(SERVER, []);
  pair("fresh");
  await removeServerFromList(SERVER);
  expect(getPangolinSession(SERVER)).toBeNull();
});
