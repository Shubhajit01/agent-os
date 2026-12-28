import { expect, test } from "bun:test"
import { linesOfAppOutput } from "./app-output-lines.ts"

const ESCAPE = String.fromCharCode(27)
const BELL = String.fromCharCode(7)

test("removes what only a terminal acts on, and cuts long lines", () => {
  const output = `${ESCAPE}[2J${ESCAPE}[3J${ESCAPE}[H${ESCAPE}]0;vite${BELL}${ESCAPE}[32mready${ESCAPE}[0m\r\n10%\r99%\nabcdefg\n`
  expect(linesOfAppOutput(output, 5)).toEqual(["ready", "99%", "abcde", "fg"])
})

test("no output is one empty line", () => {
  expect(linesOfAppOutput("", 80)).toEqual([""])
})

test("an emoji is not cut in two", () => {
  expect(linesOfAppOutput("abc🚀", 4)).toEqual(["abc🚀"])
})
