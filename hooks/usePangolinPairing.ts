import { useCallback, useEffect, useState } from "react";
import { PANGOLIN_POLL_INTERVAL_MS } from "@/constants/Pangolin";
import useRouter from "@/hooks/useAppRouter";
import { getDeviceName } from "@/utils/device";
import {
  approvalUrl,
  exchangeForCookie,
  pollPairing,
  startPairing,
} from "@/utils/pangolin/client";
import { finishPairing, getPairingChallenge } from "@/utils/pangolin/pairing";
import { savePangolinSession } from "@/utils/pangolin/store";

export type PairingStatus =
  "loading" | "waiting" | "expired" | "refused" | "error";

/** Runs the pairing screen: gets a code, waits for its approval, signs in. */
export function usePangolinPairing() {
  // Kept from the first render: finishing clears it.
  const [challenge] = useState(getPairingChallenge);
  const router = useRouter();
  const [status, setStatus] = useState<PairingStatus>("loading");
  const [code, setCode] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const close = useCallback(() => router.back(), [router.back]);

  useEffect(() => () => finishPairing(false), []);

  useEffect(() => {
    if (!challenge) return;
    const { endpoint, resourceId, serverUrl } = challenge;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const finish = async (userToken: string) => {
      setStatus("loading");
      const cookie = await exchangeForCookie(challenge, userToken);
      if (stopped) return;
      if (!cookie) {
        setStatus("refused");
        return;
      }
      savePangolinSession(serverUrl, {
        endpoint,
        resourceId,
        userToken,
        cookie,
      });
      finishPairing(true);
      close();
    };

    const fail = () => {
      if (!stopped) setStatus("error");
    };

    const poll = async (pairingCode: string) => {
      const result = await pollPairing(endpoint, pairingCode).catch(
        () => ({ status: "pending" }) as const,
      );
      if (stopped) return;
      if (result.status === "approved") {
        await finish(result.userToken).catch(fail);
      } else if (result.status === "expired") {
        setStatus("expired");
      } else {
        timer = setTimeout(() => poll(pairingCode), PANGOLIN_POLL_INTERVAL_MS);
      }
    };

    setStatus("loading");
    startPairing(endpoint, getDeviceName())
      .then((pairingCode) => {
        if (stopped) return;
        setCode(pairingCode);
        setStatus("waiting");
        timer = setTimeout(() => poll(pairingCode), PANGOLIN_POLL_INTERVAL_MS);
      })
      .catch(fail);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [challenge, attempt, close]);

  return {
    status,
    code: code ?? "",
    url: challenge && code ? approvalUrl(challenge.endpoint, code) : "",
    address: challenge ? `${challenge.endpoint}/auth/login/device` : "",
    restart: () => setAttempt((n) => n + 1),
    close,
  };
}
