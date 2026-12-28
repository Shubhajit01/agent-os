/** Enough for `MAX_OUTPUT_LINES` of a usual length. With longer lines, the agent gets fewer. */
export const MAX_OUTPUT_BYTES = 16_000

/** The error is near the end: after it, a program only cleans up. */
const MAX_OUTPUT_LINES = 80

const TERMINAL_COLORS = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, "g")

export const withoutTerminalColors = (text: string): string => text.replace(TERMINAL_COLORS, "")

/** The end of what a program printed, as an agent needs it: no terminal colors. */
export const lastLinesOfOutput = (output: string): string =>
  output.trimEnd().split(/\r?\n/).slice(-MAX_OUTPUT_LINES).map(withoutTerminalColors).join("\n")
