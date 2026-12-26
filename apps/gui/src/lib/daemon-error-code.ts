/**
 * Whether a failed daemon call failed with `code`. The daemon sends each domain error as an
 * `ApiError` whose `code` is the error's tag.
 */
export const daemonErrorCodeIs = (error: unknown, code: string): boolean =>
  typeof error === "object" &&
  error !== null &&
  "_tag" in error &&
  error._tag === "ApiError" &&
  "code" in error &&
  error.code === code
