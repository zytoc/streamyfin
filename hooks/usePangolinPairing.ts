import { useAtom } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { getDeviceNameSync } from "react-native-device-info";
import { useInterval } from "@/hooks/useInterval";
import {
  establishResourceSession,
  pollDeviceAuth,
  startDeviceAuth,
} from "@/utils/pangolin";
import { pangolinChallengeAtom } from "@/utils/pangolin/atoms";
import { savePangolinSession } from "@/utils/pangolin/store";

const POLL_INTERVAL_MS = 5000;

export type PairingStatus =
  | "starting"
  | "waiting"
  | "establishing"
  | "done"
  | "expired"
  | "error";

/**
 * Drives Pangolin device pairing: fetch a code, poll until the user claims it
 * from an authenticated device, then store the session for silent renewals.
 */
export function usePangolinPairing(onDone: () => void) {
  const [challenge, setChallenge] = useAtom(pangolinChallengeAtom);
  const [status, setStatus] = useState<PairingStatus>("starting");
  const [code, setCode] = useState<string | null>(null);
  // Guards against a second poll tick racing the exchange.
  const finishingRef = useRef(false);

  const start = useCallback(async () => {
    if (!challenge) return;
    finishingRef.current = false;
    setStatus("starting");
    setCode(null);
    try {
      const pairing = await startDeviceAuth(
        challenge.endpoint,
        "Streamyfin",
        getDeviceNameSync(),
      );
      setCode(pairing.code);
      setStatus("waiting");
    } catch {
      setStatus("error");
    }
  }, [challenge]);

  useEffect(() => {
    start();
  }, [start]);

  const finish = useCallback(
    async (userToken: string) => {
      if (!challenge) return;
      finishingRef.current = true;
      setStatus("establishing");
      try {
        const { serverUrl, endpoint, resourceGuid } = challenge;
        const cookie = await establishResourceSession(
          challenge,
          userToken,
          serverUrl,
        );
        await savePangolinSession(serverUrl, {
          endpoint,
          resourceGuid,
          userToken,
          resourceCookie: cookie ?? undefined,
        });
        setStatus("done");
        setChallenge(null);
        onDone();
      } catch {
        finishingRef.current = false;
        setStatus("error");
      }
    },
    [challenge, setChallenge, onDone],
  );

  useInterval(
    async () => {
      if (!challenge || !code || finishingRef.current) return;
      const result = await pollDeviceAuth(challenge.endpoint, code).catch(
        () => ({ status: "pending" }) as const,
      );
      if (result.status === "expired") {
        setStatus("expired");
        setCode(null);
      } else if (result.status === "verified") {
        await finish(result.token);
      }
    },
    status === "waiting" ? POLL_INTERVAL_MS : null,
  );

  const approveUrl = challenge
    ? `${challenge.endpoint}/auth/login/device${code ? `?code=${code}` : ""}`
    : "";

  return { status, code, approveUrl, restart: start };
}
