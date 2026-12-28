const ESCAPE = String.fromCharCode(27)
const BELL = String.fromCharCode(7)

/** Colors, cursor moves, screen clears and window titles that a terminal would act on. */
const TERMINAL_CONTROLS = new RegExp(
  `${ESCAPE}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BELL}${ESCAPE}]*(?:${BELL}|${ESCAPE}\\\\)?|[@-_])`,
  "g",
)

/** A terminal shows only what comes after the last carriage return of a line. */
const shownPartOfLine = (line: string): string => line.replace(/\r+$/, "").split("\r").at(-1) ?? ""

const piecesOfWidth = (line: string, width: number): ReadonlyArray<string> =>
  Array.from({ length: Math.max(1, Math.ceil(line.length / width)) }, (_, index) =>
    line.slice(index * width, (index + 1) * width),
  )

/** What an app printed, as lines that fit `width` characters. */
export const linesOfAppOutput = (output: string, width: number): ReadonlyArray<string> =>
  output
    .replace(TERMINAL_CONTROLS, "")
    .replaceAll("\t", "  ")
    .replace(/\n$/, "")
    .split("\n")
    .flatMap((line) => piecesOfWidth(shownPartOfLine(line), width))
