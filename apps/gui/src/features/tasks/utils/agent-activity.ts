import type { AgentUpdate } from "@agent-os/domain"
import type { RunLogLine } from "@agent-os/protocol"

type LogLine = typeof RunLogLine.Type
type ToolCall = Extract<AgentUpdate, { readonly _tag: "ToolCall" }>

/** One thing the agent did, as the user reads it. */
export interface AgentActivity {
  readonly startedAt: LogLine["at"]
  readonly look: "Words" | "Thought" | "ToolCall" | "FailedToolCall"
  readonly text: string
}

type Step =
  | { readonly _tag: "Message" | "Thought"; readonly at: LogLine["at"]; readonly text: string }
  | { readonly _tag: "ToolCall"; readonly at: LogLine["at"]; readonly toolCall: ToolCall }
  | { readonly _tag: "Plan"; readonly at: LogLine["at"]; readonly entries: ReadonlyArray<string> }
  | { readonly _tag: "TurnEnded"; readonly at: LogLine["at"]; readonly stopReason: string }

/** An agent sends its words in small pieces, and each tool call again when its status changes. */
const stepsOfLines = (lines: ReadonlyArray<LogLine>): ReadonlyArray<Step> => {
  const steps: Array<Step> = []
  const placeOfToolCall = new Map<string, number>()
  for (const { at, update } of lines) {
    if (update === undefined) continue
    const last = steps.at(-1)
    switch (update._tag) {
      case "Message":
      case "Thought":
        if (last?._tag === update._tag) {
          steps[steps.length - 1] = { ...last, text: last.text + update.text }
        } else steps.push({ _tag: update._tag, at, text: update.text })
        break
      case "ToolCall": {
        const place = placeOfToolCall.get(update.id)
        const known = place === undefined ? undefined : steps[place]
        if (place !== undefined && known !== undefined) {
          steps[place] = { _tag: "ToolCall", at: known.at, toolCall: update }
        } else {
          placeOfToolCall.set(update.id, steps.length)
          steps.push({ _tag: "ToolCall", at, toolCall: update })
        }
        break
      }
      case "Plan":
        if (last?._tag === "Plan") steps[steps.length - 1] = { ...last, entries: update.entries }
        else steps.push({ _tag: "Plan", at, entries: update.entries })
        break
      case "TurnEnded":
        steps.push({ _tag: "TurnEnded", at, stopReason: update.stopReason })
    }
  }
  return steps
}

const TOOL_KIND_IN_WORDS: Readonly<Record<string, string>> = {
  read: "Reads a file",
  edit: "Changes a file",
  delete: "Deletes a file",
  move: "Moves a file",
  search: "Searches the code",
  execute: "Runs a command",
  fetch: "Reads a web page",
}

const toolCallInWords = ({ kind, title, status }: ToolCall): string => {
  const words = title.trim() === "" ? (TOOL_KIND_IN_WORDS[kind] ?? "Uses a tool") : title.trim()
  return status === "failed" ? `${words} (failed)` : words
}

/** The start of a `RunOutcome` as JSON, with or without a code fence. */
const START_OF_JSON_RESULT = /(?:```json\s*)?\{\s*"(?:outcome|summary|criteria|pullRequestTitle)"/

const summaryOfJsonResult = (result: string): string => {
  const json = result.replace(/^\s*```json/, "").replace(/```\s*$/, "")
  try {
    const parsed: unknown = JSON.parse(json)
    return typeof parsed === "object" &&
      parsed !== null &&
      "summary" in parsed &&
      typeof parsed.summary === "string"
      ? parsed.summary
      : "Wrote its result"
  } catch {
    return "Writes its result"
  }
}

/** The last message of a turn holds the result as JSON, for the daemon. The user reads its summary. */
const messageInWords = (text: string): string => {
  const start = text.search(START_OF_JSON_RESULT)
  if (start === -1) return text.trim()
  const words = text.slice(0, start).trim()
  const summary = summaryOfJsonResult(text.slice(start))
  return words === "" ? summary : `${words}\n${summary}`
}

const TURN_END_IN_WORDS: Readonly<Record<string, string>> = {
  end_turn: "Finished",
  cancelled: "Was stopped",
  max_tokens: "Stopped: the answer was too long",
  max_turn_requests: "Stopped: too many steps",
  refusal: "Stopped: the agent refused the task",
}

const activityOfStep = (step: Step): AgentActivity => {
  const startedAt = step.at
  switch (step._tag) {
    case "Message":
      return { startedAt, look: "Words", text: messageInWords(step.text) }
    case "Thought":
      return { startedAt, look: "Thought", text: step.text.trim() }
    case "ToolCall":
      return {
        startedAt,
        look: step.toolCall.status === "failed" ? "FailedToolCall" : "ToolCall",
        text: toolCallInWords(step.toolCall),
      }
    case "Plan":
      return { startedAt, look: "Words", text: `Its plan: ${step.entries.join("; ")}` }
    case "TurnEnded":
      return {
        startedAt,
        look: "Words",
        text: TURN_END_IN_WORDS[step.stopReason] ?? "Stopped",
      }
  }
}

/** What the agent did in one attempt, newest first. */
export const agentActivitiesOf = (lines: ReadonlyArray<LogLine>): ReadonlyArray<AgentActivity> =>
  stepsOfLines(lines)
    .map(activityOfStep)
    .filter((activity) => activity.text !== "")
    .reverse()
