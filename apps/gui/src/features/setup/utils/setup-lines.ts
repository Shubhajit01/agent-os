import type { SetupPartState, SetupUserAction, SetupWork } from "@agent-os/domain"

/** The sign in front of a line of the setup. */
export type SetupLineMark = "Ready" | "ToDo" | "Working" | "NeedsTheUser" | "Failed" | "NotNeeded"

export interface SetupLineStatus {
  readonly mark: SetupLineMark
  readonly words: string
}

const WORK_IN_WORDS: Record<SetupWork["_tag"], string> = {
  WaitingForDocker: "Waiting for Docker",
  Downloading: "Downloading",
  Installing: "Installing",
  Starting: "Starting",
  WaitingForUser: "Waiting for you",
  Checking: "Checking that it works",
}

export const NOT_NEEDED: SetupLineStatus = { mark: "NotNeeded", words: "Not needed" }

/** The user gives their own Gitea: Agent OS connects to it and installs nothing for it. */
export const WILL_BE_CONNECTED: SetupLineStatus = { mark: "ToDo", words: "Will be connected" }

export const statusOfSetupLine = (state: SetupPartState): SetupLineStatus => {
  switch (state._tag) {
    case "Ready":
      return { mark: "Ready", words: "Ready" }
    case "Missing":
      return state.canInstall
        ? { mark: "ToDo", words: "Will be installed" }
        : { mark: "NeedsTheUser", words: "Not installed" }
    case "Stopped":
      return state.canStart
        ? { mark: "ToDo", words: "Will be started" }
        : { mark: "NeedsTheUser", words: "Not running" }
    case "SignedOut":
      return { mark: state.canSignIn ? "ToDo" : "NeedsTheUser", words: "Not signed in" }
    case "InProgress":
      return { mark: "Working", words: WORK_IN_WORDS[state.work._tag] }
    case "Failed":
      return { mark: "Failed", words: "Failed" }
  }
}

/** What the user does now in a window that is not ours. */
const USER_ACTION_IN_WORDS: Record<SetupUserAction, string> = {
  FinishTheGitInstaller: "Press Install in the window that Apple opened.",
  AcceptTheDockerTerms:
    "Docker Desktop opens now. If it shows its terms, accept them there. The install then goes on.",
  SignInInTheBrowser: "Sign in on the page that opened in your browser.",
}

export const userActionInWords = (state: SetupPartState): string | undefined => {
  if (state._tag === "SignedOut" && !state.canSignIn) return "Sign in with the agent's own program."
  return state._tag === "InProgress" && state.work._tag === "WaitingForUser"
    ? USER_ACTION_IN_WORDS[state.work.action]
    : undefined
}

/** A download with a known size, for the progress bar. */
export interface DownloadProgress {
  readonly receivedBytes: number
  readonly totalBytes: number
  readonly words: string
}

const inMegabytes = (bytes: number) => Math.round(bytes / 1_000_000)

export const downloadProgressOf = (state: SetupPartState): DownloadProgress | undefined => {
  if (state._tag !== "InProgress" || state.work._tag !== "Downloading") return undefined
  const { receivedBytes, totalBytes } = state.work
  if (totalBytes === undefined) return undefined
  const words = `${inMegabytes(receivedBytes)} of ${inMegabytes(totalBytes)} MB`
  return { receivedBytes, totalBytes, words }
}
