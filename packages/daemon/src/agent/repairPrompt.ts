/**
 * The prompt that sends a small mistake back to the agent in the session that made it: the agent
 * still has its context, so this costs much less than a new session.
 */
export const repairPrompt = (problem: string, details: ReadonlyArray<string> = []): string =>
  [
    `Agent OS checked your work and cannot use it yet: ${problem}`,
    ...details,
    "Correct only this problem. Do not start the work again.",
    "Then give the whole final answer again, in the same JSON format.",
  ].join("\n")
