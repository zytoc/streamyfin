import { router } from "expo-router";
import { PANGOLIN_REOPEN_DELAY_MS } from "@/constants/Pangolin";
import type { PangolinChallenge } from "./client";

let open: {
  challenge: PangolinChallenge;
  result: Promise<boolean>;
  settle: (paired: boolean) => void;
} | null = null;
let closedAt = Number.NEGATIVE_INFINITY;

/** What the pairing screen signs in to. */
export const getPairingChallenge = () => open?.challenge;

/** Opens the pairing screen. Resolves to whether the user finished it. */
export function requestPairing(challenge: PangolinChallenge): Promise<boolean> {
  if (open) return open.result;
  let settle!: (paired: boolean) => void;
  const result = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  open = { challenge, result, settle };
  router.push("/pangolin-pairing");
  return result;
}

/** The same for a request in the background, which waits after a cancel. */
export async function requestPairingAgain(
  challenge: PangolinChallenge,
): Promise<boolean> {
  if (!open && Date.now() - closedAt < PANGOLIN_REOPEN_DELAY_MS) return false;
  return requestPairing(challenge);
}

/** The pairing screen is done, or was closed. Only the first call counts. */
export function finishPairing(paired: boolean): void {
  if (!open) return;
  if (!paired) closedAt = Date.now();
  open.settle(paired);
  open = null;
}
