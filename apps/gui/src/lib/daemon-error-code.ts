/**
 * The code of a failed daemon call. The daemon sends each domain error as an `ApiError` whose `code`
 * is the error's tag. `undefined`: the daemon did not answer.
 */
export const daemonErrorCodeOf = (error: unknown): string | undefined =>
  typeof error === "object" &&
  error !== null &&
  "_tag" in error &&
  error._tag === "ApiError" &&
  "code" in error &&
  typeof error.code === "string"
    ? error.code
    : undefined

/** Whether a failed daemon call failed with `code`. */
export const daemonErrorCodeIs = (error: unknown, code: string): boolean =>
  daemonErrorCodeOf(error) === code
