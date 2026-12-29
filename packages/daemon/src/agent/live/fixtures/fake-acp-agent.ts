// A fake ACP adapter for AgentRuntimeAcp tests, written with the ACP SDK's agent app.
// Usage: bun fake-acp-agent.ts <mode> [slow]. `slow` waits 1 s before the final answer. Modes: ok, v2, auth, auth-at-prompt, limit-at-prompt, error-at-prompt, crash, silent, refine (answers a
// refinement turn: a question first, then a reply with the structured form; and a planning
// turn: two tasks, the second needs the first's contract), models (a model and an effort select,
// as claude-agent-acp: `haiku` offers only low and medium; the prompt `model` answers with the
// model and effort in use), models-refuses-effort (the same; setting the effort fails).
// resumes (can resume the session `ses-1`, and says so when asked `resumed?`; its running total goes on after it).
// own-mode (starts in the mode `auto`, where it edits without asking; in `default` it asks),
// own-mode-only (the same, and it offers no other mode), own-mode-stays (it accepts another mode, but stays).
// The prompt `session meta` answers with the `_meta` of `session/new`.
// chat (answers the chat of a project: with `please add` it starts a draft with the tool
// `start_requirement`, and `run one agent at a time` gives a card; as `refine` for the draft's own
// chat).
// tools (can call MCP servers inside ACP). The prompt `tool <as>` calls `tool/call` of the first
// server and asks permission the way `<as>` says (see `permissionOfToolCall`); it answers with JSON.
// limits (a plan with a 5-hour and a weekly limit, and extra usage that is off).
// Usage with a login: bun fake-acp-agent.ts sign-in-by-command|sign-in-by-agent <login file> [bad|waits]. The
// login is the file; `refine` answers after the sign-in. `bad`: the sign-in ends with no login.
// `waits`: the sign-in ends when the test writes the login file.
import { existsSync, writeFileSync } from "node:fs"
import { Readable, Writable } from "node:stream"
import {
  agent,
  McpOverAcpCaller,
  methods,
  ndJsonStream,
  RequestError,
  type SessionConfigOption,
  type SessionUpdate,
} from "@agentclientprotocol/sdk/unstable"

const mode = process.argv[2] ?? "ok"
const answersSlowly = process.argv[3] === "slow"

if (mode === "crash") {
  process.stderr.write("starting\nfake-acp: not logged in\n")
  process.exit(3)
}

const loginFile = mode.startsWith("sign-in") ? process.argv[3] : undefined
const isSignedOut = () => loginFile !== undefined && !existsSync(loginFile)
const signIn = () => {
  if (loginFile !== undefined && process.argv[4] !== "bad") writeFileSync(loginFile, "")
}
if (process.argv.includes("--sign-in")) {
  if (process.argv[4] === "waits") {
    while (isSignedOut()) await new Promise((resolve) => setTimeout(resolve, 20))
  }
  signIn()
  process.exit(0)
}
const signInMethods =
  mode === "sign-in-by-command"
    ? [{ id: "claude-ai-login", name: "Log in", type: "terminal" as const, args: ["--sign-in"] }]
    : [{ id: "chat-gpt", name: "Log in" }]

const answersRefinement = mode === "refine" || mode === "chat" || loginFile !== undefined

const hasModelOptions = mode.startsWith("models")
const chosen = { model: "default", effort: "high", mode: "auto" }
const hasModeOption = mode.startsWith("own-mode")
const modeOption = (): SessionConfigOption => ({
  id: "mode",
  name: "Mode",
  category: "mode",
  type: "select",
  currentValue: chosen.mode,
  options: (mode === "own-mode-only" ? ["auto"] : ["default", "auto"]).map((value) => ({
    value,
    name: value,
  })),
})
const effortsOf = (model: string) =>
  model === "haiku" ? ["low", "medium"] : ["low", "medium", "high", "max"]
const configOptions = (): Array<SessionConfigOption> => [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: chosen.model,
    options: [
      {
        group: "recommended",
        name: "Recommended",
        options: [{ value: "default", name: "Default (recommended)" }],
      },
      {
        group: "claude",
        name: "Claude",
        options: [
          { value: "opus", name: "Opus" },
          { value: "sonnet", name: "Sonnet" },
          { value: "haiku", name: "Haiku" },
        ],
      },
    ],
  },
  {
    id: "effort",
    name: "Effort",
    category: "thought_level",
    type: "select",
    currentValue: chosen.effort,
    options: effortsOf(chosen.model).map((value) => ({ value, name: value })),
  },
]

let isResumed = false
let sessionMeta: unknown

const mcp = new McpOverAcpCaller({ clientInfo: { name: "fake-acp", version: "1" } })
let mcpServerId: string | undefined

/** Claude Code names the MCP server in the request; Codex only in the call's own update. */
const permissionOfToolCall = (as: string) => {
  const claude = (server: string, name: string) => ({
    title: `${server}: ${name}`,
    name: `mcp__${server}__${name}`,
    _meta: { claudeCode: { mcpServer: { name: server } } },
  })
  if (as === "claude" || as === "claude-unlisted") return claude("agent_os", "greet")
  if (as === "claude-other-server") return claude("other", "greet")
  if (as === "similar-title") return { title: "agent_os: greet", name: "mcp__agent_os__greet" }
  return { title: "MCP tool call approval" }
}
const serverOfCodexCall = (as: string) =>
  as === "codex" ? "agent_os" : as === "codex-other-server" ? "other" : undefined

const cancelled = new Set<string>()
const waiters = new Map<string, () => void>()

const app = agent()
  .onRequest("initialize", () =>
    mode === "silent"
      ? new Promise<never>(() => {})
      : {
          protocolVersion: mode === "v2" ? 2 : 1,
          agentCapabilities: {
            ...(loginFile === undefined ? {} : { auth: { status: {} } }),
            ...(mode === "limits" ? { quota: {} } : {}),
            ...(mode === "tools" || mode === "chat" ? { mcpCapabilities: { acp: true } } : {}),
            ...(mode === "resumes" ? { sessionCapabilities: { resume: {} } } : {}),
          },
          authMethods: mode.startsWith("auth")
            ? [{ id: "fake-login", name: "Log in" }]
            : loginFile === undefined
              ? []
              : signInMethods,
          agentInfo: { name: "fake-acp", version: "1.2.3" },
        },
  )
  .onRequest("auth/status", () => ({
    state: isSignedOut() ? ("unauthenticated" as const) : ("authenticated" as const),
  }))
  .onRequest("quota/status", () => ({
    pools: [
      {
        poolId: "plan",
        label: "Plan usage",
        state: "available",
        meters: [
          {
            meterId: "five_hour",
            label: "5-hour limit",
            usedPercent: 42.5,
            resetsAt: "2030-01-01T18:00:00.000Z",
            window: "PT5H",
            status: "ok",
          },
          { meterId: "seven_day", label: "Weekly limit", usedPercent: 86, status: "warning" },
        ],
      },
      { poolId: "extra_usage", label: "Extra usage", state: "unavailable", meters: [] },
    ],
  }))
  .onRequest("authenticate", () => {
    signIn()
    return {}
  })
  .onRequest("session/new", ({ params }) => {
    if (mode === "auth") throw RequestError.authRequired()
    sessionMeta = params._meta
    const server = params.mcpServers[0]
    mcpServerId = server !== undefined && "serverId" in server ? server.serverId : undefined
    process.stderr.write(`session in ${params.cwd}\n`)
    if (hasModeOption) return { sessionId: "ses-1", configOptions: [modeOption()] }
    return hasModelOptions
      ? { sessionId: "ses-1", configOptions: configOptions() }
      : { sessionId: "ses-1" }
  })
  .onRequest("session/resume", ({ params }) => {
    if (params.sessionId !== "ses-1") throw RequestError.resourceNotFound(params.sessionId)
    isResumed = true
    return {}
  })
  .onRequest("session/set_config_option", ({ params }) => {
    if (hasModeOption && params.configId === "mode" && typeof params.value === "string") {
      if (mode !== "own-mode-stays") chosen.mode = params.value
      return { configOptions: [modeOption()] }
    }
    if (!hasModelOptions || !("value" in params) || typeof params.value !== "string")
      throw RequestError.invalidParams()
    if (params.configId === "model") {
      chosen.model = params.value
      const efforts = effortsOf(chosen.model)
      if (!efforts.includes(chosen.effort)) chosen.effort = efforts.at(-1) ?? "low"
    } else if (params.configId === "effort") {
      if (mode === "models-refuses-effort") throw new Error("this effort is not allowed")
      chosen.effort = params.value
    }
    return { configOptions: configOptions() }
  })
  .onNotification("session/cancel", ({ params }) => {
    cancelled.add(params.sessionId)
    waiters.get(params.sessionId)?.()
  })
  .onRequest("session/prompt", async ({ params }) => {
    if (mode === "auth-at-prompt" || isSignedOut()) throw RequestError.authRequired()
    if (mode === "limit-at-prompt") {
      throw new RequestError(-32003, "You've hit your weekly limit", {
        poolId: "plan",
        resetsAt: "2026-12-31T10:00:00.000Z",
      })
    }
    if (mode === "error-at-prompt") throw new Error("the model is not available")
    const sessionId = params.sessionId
    cancelled.delete(sessionId)
    const first = params.prompt[0]
    const text = first?.type === "text" ? first.text : ""
    const update = (u: SessionUpdate) => client.notify("session/update", { sessionId, update: u })
    const lastLine = text.split("\n").at(-1) ?? ""
    if (mode === "chat" && lastLine === "User: run one agent at a time") {
      if (mcpServerId !== undefined) {
        await mcp.request(client, mcpServerId, "tools/list", {})
        await mcp.request(client, mcpServerId, "tools/call", {
          name: "propose_setting",
          arguments: { key: "execution.parallel", value: "1" },
        })
      }
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Click the card to change it." },
      })
      return { stopReason: "end_turn" as const }
    }
    if (mode === "chat" && text.includes("You are the chat on the Home page")) {
      const asksForAChange = text.includes("User: please add")
      if (asksForAChange && mcpServerId !== undefined) {
        await mcp.request(client, mcpServerId, "tools/list", {})
        await mcp.request(client, mcpServerId, "tools/call", {
          name: "start_requirement",
          arguments: { ask: "Add a dark mode" },
        })
      }
      await update({
        sessionUpdate: "agent_message_chunk",
        content: {
          type: "text",
          text: asksForAChange ? "I started a draft." : "Nothing is running now.",
        },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "mcp servers") {
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: mcpServerId === undefined ? "none" : "one" },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text.startsWith("tool ") && mcpServerId !== undefined) {
      const as = text.slice("tool ".length)
      const server = serverOfCodexCall(as)
      const listed =
        as === "claude-unlisted"
          ? undefined
          : await mcp.request(client, mcpServerId, "tools/list", {})
      if (server !== undefined) {
        await update({
          sessionUpdate: "tool_call",
          toolCallId: "m1",
          title: `${server}: greet`,
          kind: "execute",
          rawInput: { server, tool: "greet", arguments: {} },
          _meta: { is_mcp_tool_call: true },
        })
      }
      const answer = await client.request(methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: "m1", kind: "other", ...permissionOfToolCall(as) },
        options: [
          { optionId: "once", name: "Once", kind: "allow_once" },
          { optionId: "no", name: "No", kind: "reject_once" },
        ],
      })
      const called = await mcp.request(client, mcpServerId, "tools/call", {
        name: "greet",
        arguments: { who: "you" },
      })
      await update({
        sessionUpdate: "agent_message_chunk",
        content: {
          type: "text",
          text: JSON.stringify({
            permission: answer.outcome.outcome === "selected" ? answer.outcome.optionId : "none",
            listed,
            called,
          }),
        },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "model") {
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `model: ${chosen.model}, effort: ${chosen.effort}` },
      })
      await update({
        sessionUpdate: "token_usage",
        ...(chosen.model === "default" ? { model: "claude-sonnet-5" } : {}),
        usage: { totalTokens: 1 },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "resumed?") {
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: isResumed ? "resumed" : "new" },
      })
      await update({ sessionUpdate: "token_usage", usage: { totalTokens: 100 } })
      await update({
        sessionUpdate: "usage_update",
        used: 100,
        size: 200_000,
        cost: { amount: isResumed ? 0.75 : 0.25, currency: "USD" },
        cumulativeUsage: { totalTokens: isResumed ? 300 : 100 },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "session meta") {
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: JSON.stringify(sessionMeta ?? "none") },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "env") {
      await update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `env: ${process.env.AGENT_OS_TEST_ENV ?? "unset"}` },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "usage") {
      await update({
        sessionUpdate: "token_usage",
        usage: { totalTokens: 100, inputTokens: 90, outputTokens: 10, cachedWriteTokens: 40 },
      })
      await update({
        sessionUpdate: "token_usage",
        usage: { totalTokens: 50, inputTokens: 45, outputTokens: 5, cachedWriteTokens: 20 },
      })
      return { stopReason: "end_turn" as const }
    }
    if (text === "wait") {
      const stopped = new Promise<void>((resolve) => waiters.set(sessionId, resolve))
      await update({ sessionUpdate: "token_usage", usage: { totalTokens: 7 } })
      await stopped
      await update({
        sessionUpdate: "usage_update",
        used: 7,
        size: 200_000,
        cost: { amount: 0.02, currency: "USD" },
      })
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
    const decidesItself = hasModeOption && chosen.mode === "auto"
    const answer = decidesItself
      ? undefined
      : await client.request("session/request_permission", {
          sessionId,
          toolCall: { toolCallId: "t1", title: "Edit a.txt", kind: "edit" },
          options: [
            { optionId: "always", name: "Always", kind: "allow_always" },
            { optionId: "once", name: "Once", kind: "allow_once" },
            { optionId: "no", name: "No", kind: "reject_once" },
          ],
        })
    const allowed =
      answer === undefined ||
      (answer.outcome.outcome === "selected" && answer.outcome.optionId === "once")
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
      answersRefinement && text.includes("You plan the work")
        ? JSON.stringify(plan)
        : answersRefinement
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
    await update({
      sessionUpdate: "usage_update",
      used: 1200,
      size: 200_000,
      cost: { amount: 0.25, currency: "USD" },
      cumulativeUsage: {
        totalTokens: 1200,
        inputTokens: 1000,
        outputTokens: 200,
        cachedReadTokens: 600,
        cachedWriteTokens: 300,
      },
    })
    return { stopReason: cancelled.has(sessionId) ? ("cancelled" as const) : ("end_turn" as const) }
  })

app.onNotification(methods.agent.mcp.message, mcp.handleNotification)

const connection = app.connect(
  ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  ),
)
const client = connection.client
await connection.closed
