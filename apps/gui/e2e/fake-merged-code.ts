import type { MergedCodeStatus } from "@agent-os/domain"
import type { Page } from "playwright"

interface RpcRequestMessage {
  readonly _tag: string
  readonly id: string
  readonly tag: string
}

export interface FakeMergedCode {
  /** What the daemon says about the user's folder from now on. */
  status: MergedCodeStatus
  /** When set, `project.getMergedCode` fails with this message. */
  failure: string | undefined
  /** While true, the forge hangs: `project.mergedCodeStatus` gets no answer. */
  forgeHangs: boolean
}

/**
 * The page's merged code RPCs get these answers, so a test needs no forge. Every other RPC goes to
 * the real daemon. Call it before the page opens.
 */
export const answerMergedCodeRequests = (page: Page, fake: FakeMergedCode) => {
  const exitOf = (request: RpcRequestMessage): object | undefined => {
    if (request.tag === "project.mergedCodeStatus") return { _tag: "Success", value: fake.status }
    if (request.tag !== "project.getMergedCode") return undefined
    if (fake.failure !== undefined) {
      const error = { _tag: "ApiError", code: "FilesInTheWay", message: fake.failure }
      return { _tag: "Failure", cause: [{ _tag: "Fail", error }] }
    }
    fake.status = { _tag: "InFolder" }
    return { _tag: "Success", value: fake.status }
  }
  return page.routeWebSocket(/\/rpc\?token=/, (tab) => {
    const daemon = tab.connectToServer()
    tab.onMessage((text) => {
      const parsed = JSON.parse(String(text))
      const messages: ReadonlyArray<RpcRequestMessage> = Array.isArray(parsed) ? parsed : [parsed]
      const forTheDaemon = messages.filter((message) => {
        if (fake.forgeHangs && message.tag === "project.mergedCodeStatus") return false
        const exit = message._tag === "Request" ? exitOf(message) : undefined
        if (exit === undefined) return true
        tab.send(JSON.stringify([{ _tag: "Exit", requestId: message.id, exit }]))
        return false
      })
      if (forTheDaemon.length > 0) daemon.send(JSON.stringify(forTheDaemon))
    })
  })
}
