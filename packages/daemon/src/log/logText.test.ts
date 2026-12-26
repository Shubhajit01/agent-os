import { describe, expect, test } from "bun:test"
import { DateTime } from "effect"
import fc from "fast-check"
import { logEntriesOfText, textOfLogEntry, type WrittenLogEntry } from "./logText.ts"

const line = fc.stringMatching(/^[a-zA-Z0-9":{}[\]._-][ -~]{0,40}$/)

const writtenEntry: fc.Arbitrary<WrittenLogEntry> = fc
  .record({
    at: fc
      .date({ min: new Date("2020-01-01"), max: new Date("2099-01-01"), noInvalidDate: true })
      .map(DateTime.fromDateUnsafe),
    level: fc.constantFrom("Info" as const, "Warning" as const, "Error" as const),
    message: line,
    details: fc.option(fc.array(line, { minLength: 1, maxLength: 4 }), { nil: undefined }),
  })
  .map(({ details, ...entry }) =>
    details === undefined ? entry : { ...entry, details: details.join("\n") },
  )

describe("log text", () => {
  test("every written entry reads back the same", () => {
    fc.assert(
      fc.property(fc.array(writtenEntry), (entries) => {
        expect(logEntriesOfText(entries.map(textOfLogEntry).join("\n"))).toEqual(entries)
      }),
    )
  })

  test("an entry is one line that a person can read, with its details below", () => {
    expect(
      textOfLogEntry({
        at: DateTime.makeUnsafe("2026-12-26T18:25:33.123Z"),
        level: "Error",
        message: "Work paused",
        details: "GitError: no\n    at run",
      }),
    ).toBe("2026-12-26T18:25:33.123Z ERROR   Work paused\n  GitError: no\n      at run")
  })

  test("text of a crash has no time and no level, and keeps its stack", () => {
    expect(
      logEntriesOfText("TypeError: x is not a function\n      at run (main.ts:1:1)\n\n"),
    ).toEqual([{ message: "TypeError: x is not a function", details: "    at run (main.ts:1:1)" }])
  })
})
