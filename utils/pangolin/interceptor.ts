import { AxiosError, type AxiosInstance } from "axios";
import {
  exchangeForCookie,
  type PangolinChallenge,
  parsePortalUrl,
} from "./client";
import { requestPairingAgain } from "./pairing";
import { getPangolinSession, savePangolinSession } from "./store";

declare module "axios" {
  interface AxiosRequestConfig {
    pangolinRetry?: boolean;
  }
}

// Requests that fail together share one renewal.
const renewals = new Map<string, Promise<boolean>>();

async function renew(challenge: PangolinChallenge): Promise<boolean> {
  const session = getPangolinSession(challenge.serverUrl);
  if (session) {
    try {
      const cookie = await exchangeForCookie(challenge, session.userToken);
      if (cookie) {
        savePangolinSession(challenge.serverUrl, { ...session, cookie });
        return true;
      }
    } catch {
      return false;
    }
  }
  return requestPairingAgain(challenge);
}

/**
 * Renews an ended Pangolin cookie and sends the request again. The request
 * follows the redirect, so it arrives as a sign-in page that looks like a
 * success.
 */
export function renewPangolinAccess(
  axiosInstance: AxiosInstance,
  serverUrl: string,
): void {
  axiosInstance.interceptors.response.use(async (response) => {
    const { config, request } = response;
    const challenge = parsePortalUrl(request?.responseURL ?? "", serverUrl);
    if (!challenge) return response;

    if (!config.pangolinRetry) {
      let renewal = renewals.get(serverUrl);
      if (!renewal) {
        renewal = renew(challenge).finally(() => renewals.delete(serverUrl));
        renewals.set(serverUrl, renewal);
      }
      if (await renewal) {
        return axiosInstance({ ...config, pangolinRetry: true });
      }
    }
    throw new AxiosError(
      "Pangolin sign-in needed",
      "ERR_PANGOLIN",
      config,
      request,
      response,
    );
  });
}
