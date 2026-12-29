import type {
  McpOverAcpProvider,
  RequestPermissionRequest,
  SessionUpdate,
} from "@agentclientprotocol/sdk/unstable"
import type { AgentTool, AgentToolAnswer } from "../AgentTool.ts"

/** The name of Agent OS's MCP server. An agent puts it in the names of the server's tools. */
export const AGENT_OS_MCP_SERVER = "agent_os"

/** MCP 2026-07-28, which MCP over ACP speaks. */
const MCP_VERSION = "2026-07-28"
const MCP_METHOD_NOT_FOUND = -32601
const MCP_INVALID_PARAMS = -32602

export type McpHandler = Parameters<McpOverAcpProvider["registerServer"]>[1]["handler"]

export interface AcpToolServer {
  readonly handler: McpHandler
  /** Every `session/update` goes here: Codex names the server of a call only in its updates. */
  readonly rememberToolCall: (update: SessionUpdate) => void
  /**
   * Whether a permission request is for a tool of this server. A title is never enough: the agent
   * or another MCP server writes it.
   */
  readonly isCallOfOwnTool: (request: RequestPermissionRequest) => boolean
}

const fieldOf = (value: unknown, field: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[field]
    : undefined

const complete = (result: Record<string, unknown>) => ({
  result: { resultType: "complete", ...result },
})

/** The list is for this session only, so the agent must not keep it. */
const completeAndNotCached = (result: Record<string, unknown>) =>
  complete({ ...result, ttlMs: 0, cacheScope: "private" })

const toolResult = (answer: AgentToolAnswer) =>
  complete({
    content: [
      { type: "text", text: answer._tag === "ToolGaveResult" ? answer.text : answer.reason },
    ],
    ...(answer._tag === "ToolRefused" ? { isError: true } : {}),
  })

/**
 * The tools of one session as an MCP server. `runTool` runs a tool in the session's scope.
 *
 * A call is allowed only after the agent asked this server for its tools. Codex leaves our server
 * out when the user's config has a server with the same name; then no call is ours.
 */
export const makeAcpToolServer = (
  tools: ReadonlyArray<AgentTool>,
  runTool: (tool: AgentTool, input: unknown) => Promise<AgentToolAnswer>,
): AcpToolServer => {
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]))
  const codexCallsOfOwnTools = new Set<string>()
  let agentHasListedTools = false

  const listTools = () => {
    agentHasListedTools = true
    return completeAndNotCached({
      tools: tools.map(({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema,
      })),
    })
  }

  const callTool = async (params: unknown) => {
    const name = fieldOf(params, "name")
    const tool = typeof name === "string" ? toolsByName.get(name) : undefined
    if (tool === undefined) {
      return { error: { code: MCP_INVALID_PARAMS, message: `no tool ${String(name)}` } }
    }
    return toolResult(await runTool(tool, fieldOf(params, "arguments") ?? {}))
  }

  const handler: McpHandler = async ({ method, params }) => {
    switch (method) {
      case "server/discover":
        return completeAndNotCached({
          supportedVersions: [MCP_VERSION],
          capabilities: { tools: {} },
          serverInfo: { name: AGENT_OS_MCP_SERVER, version: "1" },
        })
      case "tools/list":
        return listTools()
      case "tools/call":
        return callTool(params)
      default:
        return { error: { code: MCP_METHOD_NOT_FOUND, message: `no method ${method}` } }
    }
  }

  /** Codex: the update of an MCP tool call has `server` and `tool` as its raw input. */
  const rememberToolCall = (update: SessionUpdate) => {
    if (update.sessionUpdate !== "tool_call") return
    if (fieldOf(update._meta, "is_mcp_tool_call") !== true) return
    const tool = fieldOf(update.rawInput, "tool")
    const isOwn =
      fieldOf(update.rawInput, "server") === AGENT_OS_MCP_SERVER &&
      typeof tool === "string" &&
      toolsByName.has(tool)
    if (isOwn) codexCallsOfOwnTools.add(update.toolCallId)
    else codexCallsOfOwnTools.delete(update.toolCallId)
  }

  /** Claude Code: the request names the MCP server and the full tool name. */
  const isClaudeCallOfOwnTool = ({ toolCall }: RequestPermissionRequest) => {
    const server = fieldOf(fieldOf(toolCall._meta, "claudeCode"), "mcpServer")
    return (
      fieldOf(server, "name") === AGENT_OS_MCP_SERVER &&
      tools.some((tool) => toolCall.name === `mcp__${AGENT_OS_MCP_SERVER}__${tool.name}`)
    )
  }

  const isCallOfOwnTool = (request: RequestPermissionRequest) =>
    agentHasListedTools &&
    (isClaudeCallOfOwnTool(request) || codexCallsOfOwnTools.has(request.toolCall.toolCallId))

  return { handler, rememberToolCall, isCallOfOwnTool }
}
