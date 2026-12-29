/** Wait between checks on whether a pairing code was approved. */
export const PANGOLIN_POLL_INTERVAL_MS = 3000;

/** How long one request to Pangolin may take. */
export const PANGOLIN_REQUEST_TIMEOUT_MS = 10 * 1000;

/**
 * How long a closed pairing screen stays closed. Every request to the server
 * would otherwise open it again.
 */
export const PANGOLIN_REOPEN_DELAY_MS = 5 * 60 * 1000;
