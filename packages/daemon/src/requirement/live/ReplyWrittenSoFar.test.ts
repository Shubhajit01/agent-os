import { describe, expect, test } from "bun:test"
import fc from "fast-check"
import { replyWrittenSoFar } from "./ReplyWrittenSoFar.ts"

const answerText = (reply: string, goal: string) =>
  JSON.stringify({ reply, structured: { goal, acceptanceCriteria: [] } })

describe("replyWrittenSoFar", () => {
  test("before the reply field there is no reply", () => {
    expect(replyWrittenSoFar("")).toBeUndefined()
    expect(replyWrittenSoFar('I read the code. {"rep')).toBeUndefined()
  })

  test("a reply cut in an escape waits for the rest of the escape", () => {
    expect(replyWrittenSoFar('{"reply": "Line one\\')).toBe("Line one")
    expect(replyWrittenSoFar('{"reply": "Line one\\n')).toBe("Line one\n")
    expect(replyWrittenSoFar('{"reply": "caf\\u00')).toBe("caf")
    expect(replyWrittenSoFar('{"reply": "caf\\u00e9"')).toBe("café")
  })

  test("text before the JSON (a code fence, a sentence) is not part of the reply", () => {
    expect(replyWrittenSoFar('Here it is:\n```json\n{"reply":"Which login page?"}\n```')).toBe(
      "Which login page?",
    )
  })

  test("every cut of the answer gives the start of the reply, and the whole answer gives all of it", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (reply, goal) => {
        const text = answerText(reply, goal)
        expect(replyWrittenSoFar(text)).toBe(reply)
        for (let cut = 0; cut <= text.length; cut += 1) {
          const soFar = replyWrittenSoFar(text.slice(0, cut))
          if (soFar !== undefined) expect(reply.startsWith(soFar)).toBe(true)
        }
      }),
    )
  })
})
