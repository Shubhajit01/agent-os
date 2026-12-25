const REPLY_FIELD_START = /"reply"\s*:\s*"/

const SHORT_ESCAPES: Readonly<Record<string, string>> = {
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
}

/**
 * The `reply` of a refinement answer that the agent is still writing: the answer is JSON
 * (`RefinementTurn`), cut at any point. Gives the reply text written so far, with JSON escapes
 * decoded, or `undefined` before the agent starts the reply. An escape cut in half waits for
 * the next part. The decoded answer at the end of the turn is the true reply.
 */
export const replyWrittenSoFar = (answerTextSoFar: string): string | undefined => {
  const fieldStart = REPLY_FIELD_START.exec(answerTextSoFar)
  if (fieldStart === null) return undefined
  let reply = ""
  let index = fieldStart.index + fieldStart[0].length
  while (index < answerTextSoFar.length) {
    const character = answerTextSoFar.charAt(index)
    if (character === '"') return reply
    if (character !== "\\") {
      reply += character
      index += 1
      continue
    }
    const escaped = answerTextSoFar.charAt(index + 1)
    if (escaped === "") return reply
    if (escaped === "u") {
      const hexDigits = answerTextSoFar.slice(index + 2, index + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hexDigits)) return reply
      reply += String.fromCharCode(Number.parseInt(hexDigits, 16))
      index += 6
      continue
    }
    reply += SHORT_ESCAPES[escaped] ?? escaped
    index += 2
  }
  return reply
}
