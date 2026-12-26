import { describe, expect, test } from "bun:test"
import { Effect, type Scope } from "effect"
import { type BrowserPage, type ConnectionState, connectToDaemon } from "./connect-to-daemon.ts"

const makeFakePage = (options: {
  fragment: string
  savedToken?: string
  sessionAnswer?: { status: number; json: unknown }
}) => {
  const stored = new Map<string, string>()
  if (options.savedToken !== undefined) stored.set("agent-os.session-token", options.savedToken)
  const calls = { clearedFragment: false, postedCodes: [] as Array<unknown> }
  const page: BrowserPage = {
    origin: "http://127.0.0.1:1",
    fragment: options.fragment,
    sessionStorage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => void stored.set(key, value),
      removeItem: (key) => void stored.delete(key),
    },
    clearFragment: () => {
      calls.clearedFragment = true
    },
    goToPath: () => {},
    reload: () => {},
    postJson: async (_path, body) => {
      calls.postedCodes.push(body)
      return options.sessionAnswer ?? { status: 401, json: undefined }
    },
  }
  return { page, stored, calls }
}

const statesWhileConnecting = async (page: BrowserPage) => {
  const states: Array<ConnectionState["_tag"]> = []
  await Effect.runPromise(
    Effect.scoped(
      Effect.flatMap(Effect.scope, (scope: Scope.Scope) =>
        connectToDaemon(page, (state) => states.push(state._tag), scope),
      ),
    ),
  )
  return states
}

describe("connectToDaemon", () => {
  test("with no code and no saved token, it asks for agent-os open", async () => {
    const { page } = makeFakePage({ fragment: "" })
    expect(await statesWhileConnecting(page)).toEqual(["Connecting", "SignInNeeded"])
  })

  test("a refused code leaves the address and asks for agent-os open", async () => {
    const { page, calls, stored } = makeFakePage({ fragment: "#code=used-before" })
    expect(await statesWhileConnecting(page)).toEqual(["Connecting", "SignInNeeded"])
    expect(calls.clearedFragment).toBe(true)
    expect(calls.postedCodes).toEqual([{ code: "used-before" }])
    expect(stored.size).toBe(0)
  })

  test("an answer without a token is refused too", async () => {
    const { page } = makeFakePage({
      fragment: "#code=fresh",
      sessionAnswer: { status: 200, json: { nothing: true } },
    })
    expect(await statesWhileConnecting(page)).toEqual(["Connecting", "SignInNeeded"])
  })
})
