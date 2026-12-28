import { withoutTerminalColors } from "@agent-os/domain"

const LOCAL_ADDRESS =
  /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?![\w.-])[^\s"'<>()]*/

const PUNCTUATION_AFTER_AN_ADDRESS = /[.,;:!]+$/

/**
 * The first web address of this computer in what a program printed. It reads whole lines only: a
 * piece of output can stop in the middle of an address.
 */
export const findLocalAddress = (output: string): string | undefined => {
  const wholeLines = output.slice(0, output.lastIndexOf("\n") + 1)
  return LOCAL_ADDRESS.exec(withoutTerminalColors(wholeLines))?.[0]
    .replace(PUNCTUATION_AFTER_AN_ADDRESS, "")
    .replace("//0.0.0.0", "//localhost")
}
