import { describe, expect, test } from "bun:test"
import { matchesSearch } from "./search-text.ts"

const texts = ["TASK-12", "Add the login form", "Planned", "REQ-3"]

describe("search in a list", () => {
  test("an empty search matches", () => {
    expect(matchesSearch("", texts)).toBe(true)
    expect(matchesSearch("  ", texts)).toBe(true)
  })

  test("every word must be there, in any order and case", () => {
    expect(matchesSearch("LOGIN planned", texts)).toBe(true)
    expect(matchesSearch("task-12", texts)).toBe(true)
    expect(matchesSearch("login done", texts)).toBe(false)
  })
})
