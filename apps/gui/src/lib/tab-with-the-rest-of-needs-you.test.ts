import { describe, expect, test } from "bun:test"
import { tabWithTheRestOfNeedsYou } from "./tab-with-the-rest-of-needs-you.ts"

describe("tabWithTheRestOfNeedsYou", () => {
  test("a hidden requirement opens Requirements; only tool calls open Permissions", () => {
    expect(tabWithTheRestOfNeedsYou({ toolCalls: 3, requirements: 1 })).toBe("requirements")
    expect(tabWithTheRestOfNeedsYou({ toolCalls: 0, requirements: 3 })).toBe("requirements")
    expect(tabWithTheRestOfNeedsYou({ toolCalls: 1, requirements: 2 })).toBe("requirements")
    expect(tabWithTheRestOfNeedsYou({ toolCalls: 3, requirements: 0 })).toBe("permissions")
  })
})
