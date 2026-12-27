import { describe, expect, test } from "bun:test"
import { tabWithTheRestOfNeedsYou } from "./tab-with-the-rest-of-needs-you.ts"

describe("tabWithTheRestOfNeedsYou", () => {
  test("a waiting requirement opens Requirements; only tool calls open Permissions", () => {
    expect(tabWithTheRestOfNeedsYou(1)).toBe("requirements")
    expect(tabWithTheRestOfNeedsYou(3)).toBe("requirements")
    expect(tabWithTheRestOfNeedsYou(0)).toBe("permissions")
  })
})
