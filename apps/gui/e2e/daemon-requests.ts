import type { Page } from "playwright"

interface RpcMessage {
  readonly _tag: string
  readonly id?: string
  readonly tag?: string
  readonly payload?: { readonly project?: string }
  readonly requestId?: string
}

const messagesOf = (text: string | Buffer): ReadonlyArray<RpcMessage> => {
  const parsed = JSON.parse(String(text))
  return Array.isArray(parsed) ? parsed : [parsed]
}

export interface AskedRequest {
  readonly rpc: string
  readonly project: string | undefined
}

export interface DaemonRequests {
  /** Every request of the page so far, oldest first. */
  readonly askedRequests: () => ReadonlyArray<AskedRequest>
  /** Ends when the page got `count` answers to `rpc`, counted from the start. */
  readonly waitForAnswersTo: (rpc: string, count: number) => Promise<void>
  /** From now on, requests to `rpc` wait before they go to the daemon. */
  readonly holdRequestsTo: (rpc: string) => void
  readonly waitForHeldRequests: (count: number) => Promise<void>
  /** Sends one, and holds the others. */
  readonly sendFirstHeldRequest: () => void
  readonly sendHeldRequests: () => void
  /** The daemon does not get them: the page gets an error with this text. */
  readonly failHeldRequests: (message: string) => void
}

interface HeldRequest {
  readonly send: () => void
  readonly fail: (message: string) => void
}

const failedAnswer = (requestId: string | undefined, message: string) => ({
  _tag: "Exit",
  requestId,
  exit: {
    _tag: "Failure",
    cause: [{ _tag: "Fail", error: { _tag: "ApiError", code: "FailedByTheTest", message } }],
  },
})

/** Watches what the page asks the real daemon, and can hold it. Call it before the page opens. */
export const watchDaemonRequests = async (page: Page): Promise<DaemonRequests> => {
  const rpcOfRequest = new Map<string, string>()
  const answeredRpcs: Array<string> = []
  const asked: Array<AskedRequest> = []
  let heldRpc: string | undefined
  let heldRequests: Array<HeldRequest> = []
  await page.routeWebSocket(/\/rpc\?token=/, (tab) => {
    const daemon = tab.connectToServer()
    tab.onMessage((text) => {
      for (const message of messagesOf(text)) {
        const send = () => daemon.send(JSON.stringify([message]))
        if (message.id !== undefined && message.tag !== undefined) {
          rpcOfRequest.set(message.id, message.tag)
          asked.push({ rpc: message.tag, project: message.payload?.project })
        }
        const fail = (reason: string) =>
          tab.send(JSON.stringify([failedAnswer(message.id, reason)]))
        if (message.tag !== undefined && message.tag === heldRpc) heldRequests.push({ send, fail })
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
    askedRequests: () => [...asked],
    waitForAnswersTo: async (rpc, count) => {
      while (answeredRpcs.filter((answered) => answered === rpc).length < count) {
        await page.waitForTimeout(10)
      }
    },
    holdRequestsTo: (rpc) => {
      heldRpc = rpc
    },
    waitForHeldRequests: async (count) => {
      while (heldRequests.length < count) await page.waitForTimeout(10)
    },
    sendFirstHeldRequest: () => heldRequests.shift()?.send(),
    sendHeldRequests: () => {
      heldRpc = undefined
      for (const { send } of heldRequests) send()
      heldRequests = []
    },
    failHeldRequests: (message) => {
      heldRpc = undefined
      for (const { fail } of heldRequests) fail(message)
      heldRequests = []
    },
  }
}
