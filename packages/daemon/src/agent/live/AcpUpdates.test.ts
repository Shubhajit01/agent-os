import { describe, expect, test } from "bun:test"
import type { RequestPermissionRequest } from "@agentclientprotocol/sdk"
import { type ToolCalls, toAgentUpdate, toPermissionResponse } from "./AcpUpdates.ts"

const request = (kinds: Array<"allow_once" | "allow_always" | "reject_once" | "reject_always">) =>
  ({
    sessionId: "s",
    toolCall: { toolCallId: "t" },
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
    expect(toPermissionResponse(all, "allow")).toEqual({
      outcome: { outcome: "selected", optionId: "allow_once" },
    })
    expect(toPermissionResponse(all, "deny")).toEqual({
      outcome: { outcome: "selected", optionId: "reject_once" },
    })
    const always = request(["allow_always", "reject_always"])
    expect(toPermissionResponse(always, "allow")).toEqual({ outcome: { outcome: "cancelled" } })
  })
})
