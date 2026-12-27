import { describe, expect, test } from "bun:test"
import { greetingForHour } from "./greeting-for-hour.ts"

describe("greetingForHour", () => {
  test("the greeting follows the hour", () => {
    expect([0, 11, 12, 17, 18, 23].map(greetingForHour)).toEqual([
      "Good morning",
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good evening",
    ])
  })
})
