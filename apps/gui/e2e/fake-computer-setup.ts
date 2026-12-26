import { AgentName, type ComputerSetup, type SetupPartState } from "@agent-os/domain"
import type { Page, WebSocketRoute } from "playwright"

const READY: SetupPartState = { _tag: "Ready" }
const NOT_INSTALLED: SetupPartState = { _tag: "Missing", canInstall: true }

/** A setup with git ready; `claude` and `codex` are the only agents. */
export const computerSetupWith = (states: {
  readonly docker: SetupPartState
  readonly forge: SetupPartState
  readonly claude: SetupPartState
  readonly codex?: SetupPartState
}): ComputerSetup => ({
  parts: [
    { name: "git", state: READY },
    { name: "docker", state: states.docker },
    { name: "forge", state: states.forge },
  ],
  agents: [
    { name: AgentName.make("claude"), state: states.claude },
    { name: AgentName.make("codex"), state: states.codex ?? NOT_INSTALLED },
  ],
})

export const READY_COMPUTER = computerSetupWith({ docker: READY, forge: READY, claude: READY })

export const NEW_COMPUTER = computerSetupWith({
  docker: NOT_INSTALLED,
  forge: NOT_INSTALLED,
  claude: NOT_INSTALLED,
})

/** A message of the RPC client, as JSON on the WebSocket. */
interface RpcRequestMessage {
  readonly _tag: string
  readonly id: string
  readonly tag: string
  readonly payload: unknown
}

export interface FakeComputerSetup {
  /** The computer changes: the page sees the new setup. */
  readonly show: (setup: ComputerSetup) => void
  /** What the page asked the installer for, in order. */
  readonly installs: ReadonlyArray<unknown>
  readonly stops: () => number
}

/** Holds the daemon's answers to the requests of one RPC, while `holds()` is true. */
export interface AnswerHolding {
  readonly tag: string
  readonly holds: () => boolean
  readonly hold: (sendAnswer: () => void) => void
}

/**
 * The page's `computerSetup` RPCs get these answers, so a test does not depend on the Docker, git
 * and forge of the computer that runs it. Every other RPC goes to the real daemon. With
 * `answerHolding`, it also holds the daemon's answers to that one RPC, so a test can make it slow
 * without a real wait. Call it before the page opens.
 */

export const fakeComputerSetup = async (
  page: Page,
  firstSetup: ComputerSetup,
  answerHolding?: AnswerHolding,
): Promise<FakeComputerSetup> => {
  const heldRequestIds = new Set<unknown>()
  let setup = firstSetup
  let stopCount = 0
  const installs: Array<unknown> = []
  const watchers: Array<(setup: ComputerSetup) => void> = []

  const answerSetupRequest = (tab: WebSocketRoute, request: RpcRequestMessage): boolean => {
    const answer = (message: object) =>
      tab.send(JSON.stringify([{ requestId: request.id, ...message }]))
    const succeed = () => answer({ _tag: "Exit", exit: { _tag: "Success", value: null } })
    switch (request.tag) {
      case "computerSetup.watch": {
        const sendSetup = (now: ComputerSetup) => answer({ _tag: "Chunk", values: [now] })
        watchers.push(sendSetup)
        sendSetup(setup)
        return true
      }
      case "computerSetup.install":
        installs.push(request.payload)
        succeed()
        return true
      case "computerSetup.stopInstall":
        stopCount += 1
        succeed()
        return true
      default:
        return false
    }
  }

  await page.routeWebSocket(/\/rpc\?token=/, (tab) => {
    const daemon = tab.connectToServer()
    daemon.onMessage((text) => {
      const parsed = JSON.parse(String(text))
      const answers: ReadonlyArray<{ requestId?: unknown }> = Array.isArray(parsed)
        ? parsed
        : [parsed]
      const answersAHeldRequest = answers.some((answer) => heldRequestIds.has(answer.requestId))
      if (answerHolding !== undefined && answersAHeldRequest && answerHolding.holds()) {
        answerHolding.hold(() => tab.send(text))
      } else {
        tab.send(text)
      }
    })
    tab.onMessage((text) => {
      const parsed = JSON.parse(String(text))
      const messages: ReadonlyArray<RpcRequestMessage> = Array.isArray(parsed) ? parsed : [parsed]
      for (const message of messages) {
        if (message._tag === "Request" && message.tag === answerHolding?.tag) {
          heldRequestIds.add(message.id)
        }
      }
      const forTheDaemon = messages.filter(
        (message) => message._tag !== "Request" || !answerSetupRequest(tab, message),
      )
      if (forTheDaemon.length > 0) daemon.send(JSON.stringify(forTheDaemon))
    })
  })

  return {
    show: (nextSetup) => {
      setup = nextSetup
      for (const sendSetup of watchers) sendSetup(nextSetup)
    },
    installs,
    stops: () => stopCount,
  }
}
