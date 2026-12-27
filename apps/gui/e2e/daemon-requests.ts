import type { Page } from "playwright"

interface RpcMessage {
  readonly _tag: string
  readonly id?: string
  readonly tag?: string
  readonly requestId?: string
}

const messagesOf = (text: string | Buffer): ReadonlyArray<RpcMessage> => {
  const parsed = JSON.parse(String(text))
  return Array.isArray(parsed) ? parsed : [parsed]
}

export interface DaemonRequests {
  /** Ends when the page got `count` answers to `rpc`, counted from the start. */
  readonly waitForAnswersTo: (rpc: string, count: number) => Promise<void>
  /** From now on, requests to `rpc` wait before they go to the daemon. */
  readonly holdRequestsTo: (rpc: string) => void
  readonly waitForHeldRequests: (count: number) => Promise<void>
  /** Sends one, and holds the others. */
  readonly sendFirstHeldRequest: () => void
  readonly sendHeldRequests: () => void
}

/** Watches what the page asks the real daemon, and can hold it. Call it before the page opens. */
export const watchDaemonRequests = async (page: Page): Promise<DaemonRequests> => {
  const rpcOfRequest = new Map<string, string>()
  const answeredRpcs: Array<string> = []
  let heldRpc: string | undefined
  let sendHeld: Array<() => void> = []
  await page.routeWebSocket(/\/rpc\?token=/, (tab) => {
    const daemon = tab.connectToServer()
    tab.onMessage((text) => {
      for (const message of messagesOf(text)) {
        const send = () => daemon.send(JSON.stringify([message]))
        if (message.id !== undefined && message.tag !== undefined) {
          rpcOfRequest.set(message.id, message.tag)
        }
        if (message.tag !== undefined && message.tag === heldRpc) sendHeld.push(send)
        else send()
      }
    })
    daemon.onMessage((text) => {
      tab.send(text)
      for (const message of messagesOf(text)) {
        if (message._tag !== "Exit" || message.requestId === undefined) continue
        const rpc = rpcOfRequest.get(message.requestId)
        if (rpc !== undefined) answeredRpcs.push(rpc)
      }
    })
  })
  return {
    waitForAnswersTo: async (rpc, count) => {
      while (answeredRpcs.filter((answered) => answered === rpc).length < count) {
        await page.waitForTimeout(10)
      }
    },
    holdRequestsTo: (rpc) => {
      heldRpc = rpc
    },
    waitForHeldRequests: async (count) => {
      while (sendHeld.length < count) await page.waitForTimeout(10)
    },
    sendFirstHeldRequest: () => sendHeld.shift()?.(),
    sendHeldRequests: () => {
      heldRpc = undefined
      for (const send of sendHeld) send()
      sendHeld = []
    },
  }
}
