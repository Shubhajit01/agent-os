import type { AgentUpdate } from "@agent-os/domain"
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionUpdate,
} from "@agentclientprotocol/sdk"
import type { PermissionDecision, PermissionRequest } from "../AgentRuntime.ts"

type ToolStatus = Extract<AgentUpdate, { _tag: "ToolCall" }>["status"]

/** What the mapper keeps per session: the title and kind of each tool call it has seen. */
export type ToolCalls = Map<string, { readonly title: string; readonly kind: string }>

/**
 * One ACP `session/update` to an `AgentUpdate`, or `undefined` for kinds Agent OS does not use
 * (user message echo, mode, commands, non-text content). `tool_call_update` sends only what
 * changed, so the title and kind come from the earlier `tool_call`.
 */
export const toAgentUpdate = (update: SessionUpdate, tools: ToolCalls): AgentUpdate | undefined => {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      return update.content.type === "text"
        ? { _tag: "Message", text: update.content.text }
        : undefined
    case "agent_thought_chunk":
      return update.content.type === "text"
        ? { _tag: "Thought", text: update.content.text }
        : undefined
    case "plan":
      return { _tag: "Plan", entries: update.entries.map((e) => e.content) }
    case "tool_call": {
      const tool = { title: update.title, kind: update.kind ?? "other" }
      tools.set(update.toolCallId, tool)
      return {
        _tag: "ToolCall",
        id: update.toolCallId,
        ...tool,
        status: update.status ?? "pending",
      }
    }
    case "tool_call_update": {
      const known = tools.get(update.toolCallId)
      const tool = {
        title: update.title ?? known?.title ?? "",
        kind: update.kind ?? known?.kind ?? "other",
      }
      tools.set(update.toolCallId, tool)
      const status: ToolStatus = update.status ?? "in_progress"
      return { _tag: "ToolCall", id: update.toolCallId, ...tool, status }
    }
    default:
      return undefined
  }
}

/** The request as the caller's `PermissionPolicy` sees it. */
export const toPermissionRequest = (request: RequestPermissionRequest): PermissionRequest => ({
  toolKind: request.toolCall.kind ?? "other",
  title: request.toolCall.title ?? "",
})

/**
 * The answer to the agent: the option of kind `allow_once` or `reject_once`. Never an
 * `*_always` option: the next call asks again. No such option: `cancelled` (the agent does not
 * run the tool).
 */
export const toPermissionResponse = (
  request: RequestPermissionRequest,
  decision: PermissionDecision,
): RequestPermissionResponse => {
  const kind = decision === "allow" ? "allow_once" : "reject_once"
  const option = request.options.find((o) => o.kind === kind)
  return option === undefined
    ? { outcome: { outcome: "cancelled" } }
    : { outcome: { outcome: "selected", optionId: option.optionId } }
}
