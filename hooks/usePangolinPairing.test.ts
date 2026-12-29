import { act, renderHook } from "@testing-library/react-native";
import { PANGOLIN_POLL_INTERVAL_MS } from "@/constants/Pangolin";
import { appRouter } from "@/test-utils/stubModules";
import {
  exchangeForCookie,
  pollPairing,
  startPairing,
} from "@/utils/pangolin/client";
import { requestPairing } from "@/utils/pangolin/pairing";
import { getPangolinSession } from "@/utils/pangolin/store";
import { usePangolinPairing } from "./usePangolinPairing";

jest.mock(
  "@/hooks/useAppRouter",
  () => jest.requireActual("@/test-utils/stubModules").appRouterModule,
);
jest.mock("@/utils/pangolin/client", () => ({
  ...jest.requireActual("@/utils/pangolin/client"),
  startPairing: jest.fn(),
  pollPairing: jest.fn(),
  exchangeForCookie: jest.fn(),
}));

const SERVER = "https://fin.example.com";
const nextPoll = () =>
  act(() => jest.advanceTimersByTimeAsync(PANGOLIN_POLL_INTERVAL_MS));

let paired: Promise<boolean>;
const open = async () => {
  paired = requestPairing({
    endpoint: "https://gate.example.com",
    resourceId: "id",
    serverUrl: SERVER,
  });
  const hook = await renderHook(usePangolinPairing);
  await act(() => jest.advanceTimersByTimeAsync(0));
  return hook;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(startPairing).mockReset().mockResolvedValue("ABCD-1234");
  jest.mocked(pollPairing).mockReset().mockResolvedValue({ status: "pending" });
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

test("saves the sign-in and closes once the code is approved", async () => {
  jest
    .mocked(exchangeForCookie)
    .mockResolvedValue({ name: "p_session_token", value: "c" });
  const { result } = await open();
  expect(result.current).toMatchObject({
    status: "waiting",
    code: "ABCD-1234",
    url: "https://gate.example.com/auth/login/device?code=ABCD-1234",
  });
  await nextPoll();
  jest
    .mocked(pollPairing)
    .mockResolvedValue({ status: "approved", userToken: "user" });
  await nextPoll();
  expect(await paired).toBe(true);
  expect(getPangolinSession(SERVER)?.userToken).toBe("user");
  expect(appRouter.back).toHaveBeenCalledTimes(1);
});

test("offers a new code when the old one has expired", async () => {
  jest.mocked(pollPairing).mockResolvedValueOnce({ status: "expired" });
  const { result, unmount } = await open();
  await nextPoll();
  expect(result.current.status).toBe("expired");
  jest.mocked(startPairing).mockResolvedValue("EFGH-5678");
  await act(async () => result.current.restart());
  expect(result.current).toMatchObject({
    status: "waiting",
    code: "EFGH-5678",
  });
  await unmount();
  expect(await paired).toBe(false);
});

test("says when Pangolin refuses the account", async () => {
  jest
    .mocked(pollPairing)
    .mockResolvedValue({ status: "approved", userToken: "user" });
  jest.mocked(exchangeForCookie).mockResolvedValue(null);
  const { result, unmount } = await open();
  await nextPoll();
  expect(result.current.status).toBe("refused");
  await unmount();
});
