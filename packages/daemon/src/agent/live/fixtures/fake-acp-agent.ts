// A fake ACP adapter for AgentRuntimeAcp tests, written with the ACP SDK's agent app.
// Usage: bun fake-acp-agent.ts <mode> [slow]. `slow` waits 1 s before the final answer. Modes: ok, v2, auth, auth-at-prompt, error-at-prompt, crash, silent, refine (answers a
// refinement turn: a question first, then a reply with the structured form; and a planning
// turn: two tasks, the second needs the first's contract).
import { Readable, Writable } from "node:stream"
import { agent, ndJsonStream, RequestError, type SessionUpdate } from "@agentclientprotocol/sdk"

const mode = process.argv[2] ?? "ok"
const answersSlowly = process.argv[3] === "slow"

if (mode === "crash") {
  process.stderr.write("starting\nfake-acp: not logged in\n")
  process.exit(3)
}

const cancelled = new Set<string>()
const waiters = new Map<string, () => void>()

const app = agent()
  .onRequest("initialize", () =>
    mode === "silent"
      ? new Promise<never>(() => {})
      : {
          protocolVersion: mode === "v2" ? 2 : 1,
          agentCapabilities: {},
          authMethods: mode.startsWith("auth") ? [{ id: "fake-login", name: "Log in" }] : [],
          agentInfo: { name: "fake-acp", version: "1.2.3" },
        },
  )
  .onRequest("session/new", ({ params }) => {
    if (mode === "auth") throw RequestError.authRequired()
    process.stderr.write(`session in ${params.cwd}\n`)
    return { sessionId: "ses-1" }
  })
  .onNotification("session/cancel", ({ params }) => {
    cancelled.add(params.sessionId)
    waiters.get(params.sessionId)?.()
  })
  .onRequest("session/prompt", async ({ params }) => {
    if (mode === "auth-at-prompt") throw RequestError.authRequired()
    if (mode === "error-at-prompt") throw new Error("the model is not available")
    const sessionId = params.sessionId
    cancelled.delete(sessionId)
    const first = params.prompt[0]
    const text = first?.type === "text" ? first.text : ""
    const update = (u: SessionUpdate) => client.notify("session/update", { sessionId, update: u })
    if (text === "env") {
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `env: ${process.env.AGENT_OS_TEST_ENV ?? "unset"}` },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "wait") {
      await new Promise<void>((resolve) => waiters.set(sessionId, resolve))
      return { stopReason: "cancelled" as const }
    }
    await update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "hmm" } })
    await update({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: `echo: ${text}` },
    })
    await update({
      sessionUpdate: "plan",
      entries: [{ content: "step 1", priority: "high", status: "pending" }],
    })
    await update({
      sessionUpdate: "tool_call",
      toolCallId: "t1",
      title: "Edit a.txt",
      kind: "edit",
      status: "pending",
    })
    const answer = await client.request("session/request_permission", {
      sessionId,
      toolCall: { toolCallId: "t1", title: "Edit a.txt", kind: "edit" },
      options: [
        { optionId: "always", name: "Always", kind: "allow_always" },
        { optionId: "once", name: "Once", kind: "allow_once" },
        { optionId: "no", name: "No", kind: "reject_once" },
      ],
    })
    const allowed = answer.outcome.outcome === "selected" && answer.outcome.optionId === "once"
    await update({
      sessionUpdate: "tool_call_update",
      toolCallId: "t1",
      status: allowed ? "completed" : "failed",
    })
    // The final answer: JSON in a code fence when the prompt asks for a JSON Schema.
    const plan = {
      tasks: [
        {
          key: "api",
          title: "Add the login API",
          instructions: "Add the magic link endpoint.",
          acceptanceCriteria: ["The endpoint sends a link"],
          provides: ["rpc:auth.login"],
          needs: [],
          uses: [],
          alters: [],
          writes: ["src/auth/"],
        },
        {
          key: "ui",
          title: "Add the login form",
          instructions: "Add the form that calls the endpoint.",
          acceptanceCriteria: ["The form shows a sent message"],
          provides: [],
          needs: ["rpc:auth.login"],
          uses: [],
          alters: [],
          writes: ["src/ui/Login.tsx"],
        },
      ],
    }
    const final =
      mode === "refine" && text.includes("You plan the work")
        ? JSON.stringify(plan)
        : mode === "refine"
          ? JSON.stringify(
              text.includes("User: Magic link")
                ? {
                    reply: "Clear. I wrote the requirement.",
                    structured: {
                      goal: "Users log in with an email magic link",
                      acceptanceCriteria: ["A link in the email logs the user in"],
                      constraints: [],
                      outOfScope: ["Passwords"],
                    },
                  }
                : { reply: "Password or magic link?" },
            )
          : text.includes("JSON Schema")
            ? '```json\n{"ok":true}\n```'
            : "done"
    if (answersSlowly) await new Promise((resolve) => setTimeout(resolve, 1000))
    await update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: final } })
    return { stopReason: cancelled.has(sessionId) ? ("cancelled" as const) : ("end_turn" as const) }
  })

const connection = app.connect(
  ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  ),
)
const client = connection.client
await connection.closed
