import { type AgentUpdate, RunOutcome, type StopReason } from "@agent-os/domain"
import type { RunLogLine } from "@agent-os/protocol"
import { Option, Schema } from "effect"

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
  | { readonly _tag: "TurnEnded"; readonly at: LogLine["at"]; readonly stopReason: StopReason }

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

const FIELD_OF_RESULT = Object.keys(RunOutcome.fields).join("|")
const POSSIBLE_START_OF_RESULT = new RegExp(
  `(?:\`\`\`(?:json)?\\s*)?\\{\\s*"(?:${FIELD_OF_RESULT})"`,
  "g",
)
const RESULT_IN_PROGRESS = new RegExp(
  `^\\s*(?:\`\`\`(?:json)?\\s*)?\\{\\s*"(?:${FIELD_OF_RESULT})"`,
  "m",
)

const decodeResult = Schema.decodeUnknownOption(Schema.fromJsonString(RunOutcome))

const withoutCodeFence = (text: string) =>
  text.replace(/^```(?:json)?\s*/, "").replace(/\s*```\s*$/, "")

const wordsWithSummary = (words: string, summary: string): string =>
  words.trim() === "" ? summary : `${words.trim()}\n${summary}`

/**
 * An agent ends its last message with the result as JSON (`RunOutcome`), for the daemon. The user
 * reads its summary. While the agent still writes the message, the JSON is not complete.
 */
const messageInWords = (text: string, agentStillWritesIt: boolean): string => {
  for (const { index } of text.matchAll(POSSIBLE_START_OF_RESULT)) {
    const result = decodeResult(withoutCodeFence(text.slice(index)))
    if (Option.isSome(result)) return wordsWithSummary(text.slice(0, index), result.value.summary)
  }
  const startOfUnfinishedResult = agentStillWritesIt ? text.search(RESULT_IN_PROGRESS) : -1
  return startOfUnfinishedResult === -1
    ? text.trim()
    : wordsWithSummary(text.slice(0, startOfUnfinishedResult), "Writes its result")
}

const TURN_END_IN_WORDS: Readonly<Record<StopReason, string>> = {
  end_turn: "Finished",
  cancelled: "Was stopped",
  max_tokens: "Stopped: the answer was too long",
  max_turn_requests: "Stopped: too many steps",
  refusal: "Stopped: the agent refused the task",
}

const activityOfStep = (step: Step, isNewest: boolean): AgentActivity => {
  const startedAt = step.at
  switch (step._tag) {
    case "Message":
      return { startedAt, look: "Words", text: messageInWords(step.text, isNewest) }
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
        text: TURN_END_IN_WORDS[step.stopReason],
      }
  }
}

/** What the agent did in one attempt, newest first. */
export const agentActivitiesOf = (lines: ReadonlyArray<LogLine>): ReadonlyArray<AgentActivity> =>
  stepsOfLines(lines)
    .map((step, place, steps) => activityOfStep(step, place === steps.length - 1))
    .filter((activity) => activity.text !== "")
    .reverse()
