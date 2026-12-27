import { expect, test } from "bun:test"
import { momentInWords } from "./moment-in-words.ts"

const now = new Date(2026, 11, 27, 21, 0)
const momentAt = (...parts: [number, number, number, number, number]) => ({
  epochMilliseconds: new Date(...parts).getTime(),
})

test("a time today has no date; a time on another day has one", () => {
  expect(momentInWords(momentAt(2026, 11, 27, 23, 30), now)).toBe("at 11:30 PM")
  expect(momentInWords(momentAt(2026, 11, 31, 10, 0), now)).toBe("on Thu, Dec 31 at 10:00 AM")
})
