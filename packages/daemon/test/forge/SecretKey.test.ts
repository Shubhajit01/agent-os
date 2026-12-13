import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import fc from "fast-check"
import { SecretKey } from "../../src/index.ts"

const isKey = Schema.is(SecretKey)

describe("SecretKey", () => {
  test("simple names with parts pass", () => {
    for (const key of ["forge/gitea", "forge/github", "agent/claude.token", "a"]) {
      expect(isKey(key)).toBe(true)
    }
  })

  test("a key can never leave the store folder", () => {
    for (const key of ["", "/x", "x/", "../x", "x/../y", "x/./y", ".x", "x//y", "X", "x\\y"]) {
      expect(isKey(key)).toBe(false)
    }
  })

  test("no valid key has an empty, '.' or '..' part (property)", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", "1", ".", "/", "-", "_") }), (key) => {
        if (!isKey(key)) return true
        return key.split("/").every((part) => part !== "" && part !== "." && part !== "..")
      }),
    )
  })
})
