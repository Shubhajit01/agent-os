import type { ReworkReason } from "@agent-os/domain"

const PROBLEM_BY_ERROR_CODE: Readonly<Record<string, string>> = {
  ForgeNotConnected: "no forge is connected",
  ForgeConnectionStoreError: "Agent OS cannot read the forge connection",
  ForgeAuthFailed: "the forge did not accept the sign-in",
  AgentAuthRequired: "the agent needs you to sign in again",
  AgentUsageLimitReached: "the agent reached its usage limit",
  AgentNotFound: "no agent is added",
}

/** An error in the user's words: a known code gets its own words, any other its text. */
export const problemInWords = (errorCode: string, message: string): string =>
  PROBLEM_BY_ERROR_CODE[errorCode] ??
  (message === "" || message === errorCode ? "an error with no details" : message)

const REWORK_IN_WORDS: Readonly<Record<ReworkReason, string>> = {
  conflict: "The PR conflicts with newer code",
  "checks-failed": "The checks of the PR failed",
  "changes-requested": "The review of the PR asks for changes",
}

const isReworkReason = (word: string): word is ReworkReason => word in REWORK_IN_WORDS

const PROBLEM_WITH_CODE = /^([\w-]+): (.*)$/s

/** "GitError: git fetch failed" as "git fetch failed": the user needs no error code. */
const withoutErrorCode = (note: string): string => {
  const [, code, details] = PROBLEM_WITH_CODE.exec(note) ?? []
  return code !== undefined && details !== undefined && /^[A-Z]\w+$/.test(code)
    ? problemInWords(code, details)
    : note
}

/**
 * Why the last attempt of a planned task did not finish it, from `Task.note`: the daemon writes an
 * error ("GitError: git fetch failed"), a problem of the PR ("checks-failed: unit tests") or words.
 */
export const lastAttemptProblemInWords = (note: string): string => {
  if (note === "stopped") return "The last attempt was stopped"
  const [, code, details] = PROBLEM_WITH_CODE.exec(note) ?? []
  if (code !== undefined && isReworkReason(code)) return `${REWORK_IN_WORDS[code]}: ${details}`
  return `The last attempt stopped: ${withoutErrorCode(note)}`
}

/** Why a task failed, from `Task.note`: "attempt 3: AgentStartError: …", or what the agent said. */
export const taskFailureInWords = (note: string | undefined): string => {
  if (note === undefined || note === "") return "It failed with no details"
  const [, attempt, problem] = /^attempt (\d+): (.*)$/s.exec(note) ?? []
  return attempt === undefined || problem === undefined
    ? withoutErrorCode(note)
    : `It failed after ${attempt} attempts: ${withoutErrorCode(problem)}`
}
