import { describe, expect, test } from "bun:test"
import type { RequestPermissionRequest } from "@agentclientprotocol/sdk"
import {
  allows,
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
    expect(toPermissionResponse(all, "workspace-write")).toEqual({
      outcome: { outcome: "selected", optionId: "allow_once" },
    })
    expect(toPermissionResponse(all, "read-only")).toEqual({
      outcome: { outcome: "selected", optionId: "reject_once" },
    })
    const always = request(["allow_always", "reject_always"])
    expect(toPermissionResponse(always, "workspace-write")).toEqual({
      outcome: { outcome: "cancelled" },
    })
  })

  test("access: read-only reads; workspace-write also edits and runs; never fetch", () => {
    for (const kind of ["read", "search", "think"]) {
      expect(allows("read-only", kind)).toBe(true)
      expect(allows("workspace-write", kind)).toBe(true)
    }
    for (const kind of ["edit", "delete", "move", "execute"]) {
      expect(allows("read-only", kind)).toBe(false)
      expect(allows("workspace-write", kind)).toBe(true)
    }
    for (const kind of ["fetch", "switch_mode", "other", undefined]) {
      expect(allows("workspace-write", kind)).toBe(false)
    }
  })

  test("result: trimmed text; with a schema, a JSON code fence is removed", () => {
    expect(turnResult("  done \n", false)).toBe("done")
    expect(turnResult("", true)).toBeUndefined()
    expect(turnResult('```json\n{"a":1}\n```', true)).toBe('{"a":1}')
    expect(turnResult('{"a":1}', true)).toBe('{"a":1}')
  })
})
