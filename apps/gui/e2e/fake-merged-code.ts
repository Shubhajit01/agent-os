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
  /** While true, the forge hangs: `project.getMergedCode` gets no answer. */
  forgeHangs: boolean
}

/**
 * The page's `project.getMergedCode` gets these answers, so a test needs no forge. Every other RPC
 * goes to the real daemon. Call it before the page opens.
 */
export const answerMergedCodeRequests = (page: Page, fake: FakeMergedCode) => {
  return page.routeWebSocket(/\/rpc\?token=/, (tab) => {
    const daemon = tab.connectToServer()
    tab.onMessage((text) => {
      const parsed = JSON.parse(String(text))
      const messages: ReadonlyArray<RpcRequestMessage> = Array.isArray(parsed) ? parsed : [parsed]
      const forTheDaemon = messages.filter((message) => {
        if (message._tag !== "Request" || message.tag !== "project.getMergedCode") return true
        if (fake.forgeHangs) return false
        const exit = { _tag: "Success", value: fake.status }
        tab.send(JSON.stringify([{ _tag: "Exit", requestId: message.id, exit }]))
        return false
      })
      if (forTheDaemon.length > 0) daemon.send(JSON.stringify(forTheDaemon))
    })
  })
}
