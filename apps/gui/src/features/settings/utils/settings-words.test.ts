import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { durationInWords, startedAgo } from "./settings-words.ts"

describe("settings words", () => {
  test("startedAgo counts minutes, then hours, then days", () => {
    const now = new Date("2026-12-25T12:00:00Z")
    const at = (iso: string) => DateTime.makeUnsafe(iso)
    expect(startedAgo(at("2026-12-25T11:59:40Z"), now)).toBe("Started just now")
    expect(startedAgo(at("2026-12-25T11:55:00Z"), now)).toBe("Started 5 min ago")
    expect(startedAgo(at("2026-12-25T10:00:00Z"), now)).toBe("Started 2 h ago")
    expect(startedAgo(at("2026-12-20T12:00:00Z"), now)).toBe("Started 5 days ago")
  })

  test("durationInWords says hours and minutes, one or more", () => {
    expect([30, 60, 90, 150, 630].map(durationInWords)).toEqual([
      "30 minutes",
      "1 hour",
      "1 hour 30 minutes",
      "2 hours 30 minutes",
      "10 hours 30 minutes",
    ])
  })
})
