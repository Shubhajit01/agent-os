import { describe, expect, test } from "bun:test"
import type { RequestPermissionRequest } from "@agentclientprotocol/sdk/unstable"
import {
  answerFromAccessAlone,
  requestedToolCallOf,
  type ToolCalls,
  toAgentUpdate,
  toPermissionResponse,
  turnResult,
} from "./AcpUpdates.ts"

const request = (kinds: Array<"allow_once" | "allow_always" | "reject_once" | "reject_always">) =>
  ({
    sessionId: "s",
    toolCall: { toolCallId: "t", kind: "edit" },
    options: kinds.map((kind) => ({ optionId: kind, name: kind, kind })),
  }) as RequestPermissionRequest

describe("ACP mapping", () => {
  test("a tool_call_update keeps the title and kind of its tool_call", () => {
    const tools: ToolCalls = new Map()
    toAgentUpdate(
      { sessionUpdate: "tool_call", toolCallId: "t", title: "Run tests", kind: "execute" },
      tools,
    )
    expect(
      toAgentUpdate(
        { sessionUpdate: "tool_call_update", toolCallId: "t", status: "failed" },
        tools,
      ),
    ).toEqual({
      _tag: "ToolCall",
      id: "t",
      title: "Run tests",
      kind: "execute",
      status: "failed",
    })
  })

  test("non-text content and other update kinds are left out", () => {
    const image = { type: "image", data: "", mimeType: "image/png" } as const
    expect(
      toAgentUpdate({ sessionUpdate: "agent_message_chunk", content: image }, new Map()),
    ).toBeUndefined()
    expect(
      toAgentUpdate(
        { sessionUpdate: "user_message_chunk", content: { type: "text", text: "x" } },
        new Map(),
      ),
    ).toBeUndefined()
  })

  test("permissions: once only, never an always option", () => {
    const all = request(["allow_always", "allow_once", "reject_always", "reject_once"])
    expect(toPermissionResponse(all, { _tag: "Allowed" })).toEqual({
      outcome: { outcome: "selected", optionId: "allow_once" },
    })
    expect(toPermissionResponse(all, { _tag: "Denied" })).toEqual({
      outcome: { outcome: "selected", optionId: "reject_once" },
    })
    const always = request(["allow_always", "reject_always"])
    expect(toPermissionResponse(always, { _tag: "Allowed" })).toEqual({
      outcome: { outcome: "cancelled" },
    })
  })

  test("with no answerer: read-only reads; workspace-write also edits and runs; never fetch", () => {
    const answer = (access: "read-only" | "workspace-write", toolKind: string) =>
      answerFromAccessAlone(access, { toolKind, title: "t", subject: "s" })._tag
    for (const kind of ["read", "search", "think"]) {
      expect(answer("read-only", kind)).toBe("Allowed")
      expect(answer("workspace-write", kind)).toBe("Allowed")
    }
    for (const kind of ["edit", "delete", "move", "execute"]) {
      expect(answer("read-only", kind)).toBe("Denied")
      expect(answer("workspace-write", kind)).toBe("Allowed")
    }
    for (const kind of ["fetch", "switch_mode", "other"]) {
      expect(answer("workspace-write", kind)).toBe("Denied")
    }
  })

  test("the subject of a tool call is its command, else its path, else its title", () => {
    const asked = (toolCall: object) =>
      requestedToolCallOf({ sessionId: "s", options: [], toolCall } as never).subject
    expect(asked({ toolCallId: "t", kind: "execute", rawInput: { command: "bun test" } })).toBe(
      "bun test",
    )
    expect(asked({ toolCallId: "t", kind: "edit", locations: [{ path: "/w/a.ts" }] })).toBe(
      "/w/a.ts",
    )
    expect(asked({ toolCallId: "t", title: "Think" })).toBe("Think")
  })

  test("result: trimmed text; with a schema, a JSON code fence is removed", () => {
    expect(turnResult("  done \n", false)).toBe("done")
    expect(turnResult("", true)).toBeUndefined()
    expect(turnResult('```json\n{"a":1}\n```', true)).toBe('{"a":1}')
    expect(turnResult('{"a":1}', true)).toBe('{"a":1}')
  })
})
