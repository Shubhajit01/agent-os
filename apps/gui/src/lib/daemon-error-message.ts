/** What the GUI shows for a failed daemon call: the daemon's message, or that it did not answer. */
export const daemonErrorMessage = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string" &&
  error.message !== ""
    ? error.message
    : "The daemon did not answer."
