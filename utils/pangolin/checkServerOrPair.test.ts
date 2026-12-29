import { router } from "@/test-utils/expoRouter";
import {
  checkJellyfinServer,
  HttpNotTriedError,
} from "@/utils/jellyfin/checkServer";
import { checkServerOrPair } from "./checkServerOrPair";
import { detectPangolin } from "./client";
import { finishPairing } from "./pairing";

jest.mock("@/utils/jellyfin/checkServer", () => ({
  ...jest.requireActual("@/utils/jellyfin/checkServer"),
  checkJellyfinServer: jest.fn(),
}));
jest.mock("./client", () => ({
  ...jest.requireActual("./client"),
  detectPangolin: jest.fn(),
}));

const check = jest.mocked(checkJellyfinServer);
const detect = jest.mocked(detectPangolin);
const server = { url: "https://fin.example.com", name: "Fin" };
const challenge = {
  endpoint: "https://gate.example.com",
  resourceId: "id",
  serverUrl: server.url,
};

beforeEach(() => {
  check.mockReset();
  detect.mockReset().mockResolvedValue(null);
});

test("leaves a server that answers alone", async () => {
  check.mockResolvedValue(server);
  expect(await checkServerOrPair("fin", undefined, {})).toBe(server);
  expect(detect).not.toHaveBeenCalled();
});

test("checks again after pairing", async () => {
  // A paired server with an ended cookie is refused this way.
  check
    .mockRejectedValueOnce(new HttpNotTriedError())
    .mockResolvedValueOnce(server);
  detect.mockResolvedValue(challenge);
  const result = checkServerOrPair("fin", undefined, {});
  await new Promise(setImmediate);
  expect(router.push).toHaveBeenCalledWith("/pangolin-pairing");
  finishPairing(true);
  expect(await result).toBe(server);
});

test("keeps the first refusal without Pangolin", async () => {
  check.mockRejectedValue(new HttpNotTriedError());
  await expect(checkServerOrPair("fin", undefined, {})).rejects.toThrow(
    HttpNotTriedError,
  );
});

test("opens nothing for a check the user has left", async () => {
  check.mockResolvedValue(undefined);
  detect.mockResolvedValue(challenge);
  const options = { isWanted: () => false };
  expect(await checkServerOrPair("fin", undefined, options)).toBeUndefined();
  expect(router.push).not.toHaveBeenCalled();
});
