import {
  type AgentAccess,
  type AgentUpdate,
  DEFAULT_AUTONOMY_LEVEL,
  decideToolCall,
  type RequestedToolCall,
} from "@agent-os/domain"
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionUpdate,
} from "@agentclientprotocol/sdk/unstable"
import type { ToolCallAnswer } from "../AgentRuntime.ts"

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

const textField = (input: unknown, field: string): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined
  const value = (input as Record<string, unknown>)[field]
  return typeof value === "string" ? value : undefined
}

/**
 * The tool call an ACP agent asks to make, as `decideToolCall` reads it. The subject is the
 * command, the URL or the path from the raw input, else the first location, else the title.
 */
export const requestedToolCallOf = (request: RequestPermissionRequest): RequestedToolCall => {
  const { toolCall } = request
  const title = toolCall.title ?? ""
  const subject =
    textField(toolCall.rawInput, "command") ??
    textField(toolCall.rawInput, "url") ??
    textField(toolCall.rawInput, "path") ??
    toolCall.locations?.[0]?.path ??
    title
  return { toolKind: toolCall.kind ?? "other", title, subject }
}

/**
 * The answer of a session that has no answerer (chat, planning, and task attempts until they
 * get one): `decideToolCall` with no rules at the default level; `AskTheUser` is `Denied`.
 */
export const answerFromAccessAlone = (
  access: AgentAccess,
  toolCall: RequestedToolCall,
): ToolCallAnswer => {
  const verdict = decideToolCall({
    access,
    autonomy: DEFAULT_AUTONOMY_LEVEL,
    rules: [],
    task: undefined,
    toolCall,
  })
  return verdict._tag === "AskTheUser" ? { _tag: "Denied" } : verdict
}

/**
 * The answer to the agent: the option of kind `allow_once` or `reject_once`. Never an
 * `*_always` option: the next call asks again, and the rules stay with Agent OS. No such option:
 * `cancelled` (the agent does not run the tool).
 */
export const toPermissionResponse = (
  request: RequestPermissionRequest,
  answer: ToolCallAnswer,
): RequestPermissionResponse => {
  const kind = answer._tag === "Allowed" ? "allow_once" : "reject_once"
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
