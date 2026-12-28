import type { AppRunEnd } from "@agent-os/domain"

/** Why the last run failed, or `undefined` when it did not: a command that ends with code 0 is fine. */
export const failureOfRun = (end: AppRunEnd | undefined): string | undefined => {
  if (end?._tag === "EndedWithCode" && end.exitCode !== 0) {
    return `The app ended with code ${end.exitCode}.`
  }
  if (end?._tag === "DidNotStart") return `The app did not start: ${end.problem}`
  return undefined
}
