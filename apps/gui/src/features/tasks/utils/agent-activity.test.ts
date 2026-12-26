import { describe, expect, test } from "bun:test"
import type { AgentUpdate } from "@agent-os/domain"
import { DateTime } from "effect"
import { agentActivitiesOf } from "./agent-activity.ts"

const activitiesOf = (...updates: ReadonlyArray<AgentUpdate>) =>
  agentActivitiesOf(
    updates.map((update, second) => ({
      at: DateTime.makeUnsafe(second * 1000),
      kind: update._tag,
      text: "",
      update,
    })),
  )
const textsOf = (...updates: ReadonlyArray<AgentUpdate>) =>
  activitiesOf(...updates).map((activity) => activity.text)

const message = (text: string): AgentUpdate => ({ _tag: "Message", text })
const toolCall = (
  id: string,
  status: Extract<AgentUpdate, { _tag: "ToolCall" }>["status"],
  title = `Read ${id}.ts`,
): AgentUpdate => ({ _tag: "ToolCall", id, kind: "read", title, status })

describe("agentActivitiesOf", () => {
  test("small pieces of a message are one step, and the newest step is first", () => {
    expect(
      textsOf(message("I read "), message("the code."), toolCall("a", "pending"), message("Ok")),
    ).toEqual(["Ok", "Read a.ts", "I read the code."])
  })

  test("a tool call is one step while its status changes, also with other steps between", () => {
    const activities = activitiesOf(
      toolCall("a", "pending"),
      toolCall("b", "in_progress"),
      toolCall("a", "failed"),
    )
    expect(activities.map(({ text, look }) => [text, look])).toEqual([
      ["Read b.ts", "ToolCall"],
      ["Read a.ts (failed)", "FailedToolCall"],
    ])
  })

  test("a tool call with no title says what kind it is", () => {
    expect(textsOf(toolCall("a", "completed", ""))).toEqual(["Reads a file"])
  })

  const result = '{ "outcome": "changed", "summary": "Added the login API.", "criteria": [] }'

  test("the JSON result at the end shows only its summary, with any code fence", () => {
    expect(textsOf(message(result))).toEqual(["Added the login API."])
    for (const fence of ["```json", "```"]) {
      expect(textsOf(message(`All tests pass.\n${fence}\n${result}\n\`\`\``))).toEqual([
        "All tests pass.\nAdded the login API.",
      ])
    }
    expect(textsOf(message(`It returns {"summary": "x"} now.\n${result}`))).toEqual([
      'It returns {"summary": "x"} now.\nAdded the login API.',
    ])
  })

  test("a result that the agent still writes is not shown as JSON", () => {
    expect(textsOf(message(`Done.\n${result.slice(0, 30)}`))).toEqual(["Done.\nWrites its result"])
  })

  test("other JSON in a message stays", () => {
    const words = 'The API returns {"summary": "x"} now. Next I change the tests.'
    expect(textsOf(message(words))).toEqual([words])
  })

  test("the end of a turn says how it ended", () => {
    expect(textsOf({ _tag: "TurnEnded", stopReason: "cancelled" })).toEqual(["Was stopped"])
  })
})
