import type { CustomHeader } from "@/utils/customHeaders";
import {
  type CheckedServer,
  type CheckOptions,
  checkJellyfinServer,
  HttpNotTriedError,
} from "@/utils/jellyfin/checkServer";
import { detectPangolin } from "./client";
import { requestPairing } from "./pairing";

/**
 * `checkJellyfinServer`, which also signs in to Pangolin when that stands in
 * front of the server, and then checks again.
 */
export async function checkServerOrPair(
  address: string,
  headers: CustomHeader[] | undefined,
  options: CheckOptions,
): Promise<CheckedServer | undefined> {
  const check = () => checkJellyfinServer(address, headers, undefined, options);
  const isWanted = options.isWanted ?? (() => true);

  let refusal: HttpNotTriedError | undefined;
  try {
    const server = await check();
    if (server || !isWanted()) return server;
  } catch (error) {
    if (!(error instanceof HttpNotTriedError)) throw error;
    refusal = error;
  }

  const challenge = await detectPangolin(address);
  if (challenge && isWanted() && (await requestPairing(challenge))) {
    return check();
  }
  if (refusal) throw refusal;
  return undefined;
}
