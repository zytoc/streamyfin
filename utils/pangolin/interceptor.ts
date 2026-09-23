import type { AxiosInstance } from "axios";
import {
  detectChallenge,
  type PangolinChallenge,
  PORTAL_PATH_RE,
} from "./index";
import { refreshResourceSession } from "./session";
import { getPangolinSession } from "./store";

/** Raised when the tunnel needs a (re-)pairing only the user can complete. */
export class PangolinAuthRequiredError extends Error {
  challenge: PangolinChallenge;
  constructor(challenge: PangolinChallenge) {
    super("Pangolin authentication required");
    this.name = "PangolinAuthRequiredError";
    this.challenge = challenge;
  }
}

// One in-flight recovery per server, so parallel 'blocked' responses share it.
const recovering = new Map<string, Promise<boolean>>();

function isPortalUrl(url: string): boolean {
  try {
    return PORTAL_PATH_RE.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * Handle tunnel drop-outs on a Jellyfin axios instance. XHR follows Pangolin's
 * redirect transparently, so a blocked call arrives as a 200 of portal HTML.
 * Detect that, re-establish the resource session from stored pairing, and retry
 * once. `onChallenge` fires when recovery needs the user.
 */
export function attachPangolinInterceptor(
  axiosInstance: AxiosInstance,
  serverUrl: string,
  onChallenge: (challenge: PangolinChallenge) => void,
): () => void {
  const interceptorId = axiosInstance.interceptors.response.use(
    async (response) => {
      const finalUrl: string | undefined = response.request?.responseURL;
      if (!finalUrl || !isPortalUrl(finalUrl)) return response;
      if (response.config?._pangolinRetry) {
        return raiseChallenge(serverUrl, finalUrl, onChallenge);
      }

      let attempt = recovering.get(serverUrl);
      if (!attempt) {
        attempt = recover(serverUrl).finally(() =>
          recovering.delete(serverUrl),
        );
        recovering.set(serverUrl, attempt);
      }
      if (await attempt) {
        return axiosInstance({ ...response.config, _pangolinRetry: true });
      }
      return raiseChallenge(serverUrl, finalUrl, onChallenge);
    },
    undefined,
  );
  return () => axiosInstance.interceptors.response.eject(interceptorId);
}

async function recover(serverUrl: string): Promise<boolean> {
  const stored = await getPangolinSession(serverUrl);
  if (!stored) return false;
  if (await refreshResourceSession(serverUrl, stored)) return true;

  // Another caller may have restored the session in the meantime.
  return await detectChallenge(serverUrl)
    .then((c) => c === null)
    .catch(() => false);
}

async function raiseChallenge(
  serverUrl: string,
  portalUrl: string,
  onChallenge: (challenge: PangolinChallenge) => void,
): Promise<never> {
  const challenge =
    (await detectChallenge(serverUrl).catch(() => null)) ??
    fallbackChallenge(serverUrl, portalUrl);
  onChallenge(challenge);
  throw new PangolinAuthRequiredError(challenge);
}

function fallbackChallenge(
  serverUrl: string,
  portalUrl: string,
): PangolinChallenge {
  const { origin, pathname } = new URL(portalUrl);
  return {
    endpoint: origin,
    resourceGuid: pathname.match(PORTAL_PATH_RE)?.[1] ?? "",
    serverUrl,
  };
}

declare module "axios" {
  interface AxiosRequestConfig {
    _pangolinRetry?: boolean;
  }
}
