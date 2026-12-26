import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import { linesOfLogEntry, timeOfLogLine } from "./log-lines.ts"

const at = DateTime.makeUnsafe("2026-12-26T18:25:33.123Z")

describe("linesOfLogEntry", () => {
  test("only the first line has the time and the level", () => {
    const lines = linesOfLogEntry(
      { at, level: "Error", message: "abcdef", details: "why\n\tat run" },
      4,
    )
    expect(lines).toEqual([
      { at: new Date("2026-12-26T18:25:33.123Z"), level: "Error", text: "abcd", isDetail: false },
      { text: "ef", isDetail: false },
      { text: "why", isDetail: true },
      { text: "    ", isDetail: true },
      { text: "at r", isDetail: true },
      { text: "un", isDetail: true },
    ])
  })

  test("a tab in the message is four spaces", () => {
    expect(linesOfLogEntry({ message: "a\tb" }, 80).map(({ text }) => text)).toEqual(["a    b"])
  })

  test("text of a crash has no time and no level", () => {
    expect(linesOfLogEntry({ message: "boom" }, 80)).toEqual([{ text: "boom", isDetail: false }])
  })

  test("a character that takes two code units stays whole", () => {
    expect(linesOfLogEntry({ message: "a🤖b" }, 2).map(({ text }) => text)).toEqual(["a🤖", "b"])
  })
})

test("timeOfLogLine has two digits in each part", () => {
  expect(timeOfLogLine(new Date(2026, 11, 26, 8, 5, 3))).toBe("08:05:03")
})
