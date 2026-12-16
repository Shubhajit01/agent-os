import type { AgentAccess, AgentUpdate } from "@agent-os/domain"
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionUpdate,
} from "@agentclientprotocol/sdk"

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

/** ACP tool kinds that `read-only` allows. `fetch` (network) is never allowed. */
const READ_KINDS: ReadonlySet<string> = new Set(["read", "search", "think"])
/** ACP tool kinds that `workspace-write` allows on top: work in the working folder. */
const WRITE_KINDS: ReadonlySet<string> = new Set(["edit", "delete", "move", "execute"])

/** Whether `access` allows a tool call of this ACP `ToolKind` (docs/agent-drivers.md, "Access"). */
export const allows = (access: AgentAccess, toolKind: string | null | undefined): boolean => {
  const kind = toolKind ?? "other"
  return READ_KINDS.has(kind) || (access === "workspace-write" && WRITE_KINDS.has(kind))
}

/**
 * The answer to the agent: the option of kind `allow_once` or `reject_once`. Never an
 * `*_always` option: the next call asks again. No such option: `cancelled` (the agent does not
 * run the tool).
 */
export const toPermissionResponse = (
  request: RequestPermissionRequest,
  access: AgentAccess,
): RequestPermissionResponse => {
  const kind = allows(access, request.toolCall.kind) ? "allow_once" : "reject_once"
  const option = request.options.find((o) => o.kind === kind)
  return option === undefined
    ? { outcome: { outcome: "cancelled" } }
    : { outcome: { outcome: "selected", optionId: option.optionId } }
}

/**
 * The prompt text with the answer format, for `outputSchema`: ACP has no structured output,
 * so the agent is asked for JSON only.
 */
export const withOutputSchema = (text: string, schema: Readonly<Record<string, unknown>>) =>
  `${text}\n\nEnd with your final answer: only JSON that matches this JSON Schema, with no other text.\n${JSON.stringify(schema)}`

/** The final answer from the turn's message text; with a schema, a JSON code fence is removed. */
export const turnResult = (messages: string, structured: boolean): string | undefined => {
  const text = messages.trim()
  if (text === "") return undefined
  if (!structured) return text
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n```\s*$/.exec(text)
  return fenced?.[1] ?? text
}
