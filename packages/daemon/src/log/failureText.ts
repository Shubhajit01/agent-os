import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { Cause, Formatter } from "effect"

const isTaggedFailure = (failure: object): failure is TaggedFailure =>
  "_tag" in failure && typeof failure._tag === "string"

const stackLinesOf = (error: Error) =>
  (error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line))

const FIELDS_OF_EVERY_ERROR = new Set(["_tag", "name", "message", "stack", "cause"])

/** The fields that the description leaves out, such as the command of a `GitError`. */
const otherFieldLinesOf = (failure: TaggedFailure, description: string) =>
  Object.entries(failure)
    .filter(([name]) => !FIELDS_OF_EVERY_ERROR.has(name))
    .filter(([, value]) => typeof value === "string" || typeof value === "number")
    .filter(([, value]) => value !== "" && !description.includes(String(value)))
    .map(([name, value]) => `${name}: ${value}`)

/** How deep `cause` inside `cause` is followed: an error can name itself as its cause. */
const MAX_NESTED_CAUSES = 5

const linesOfFailure = (failure: unknown, nestedCauses: number): ReadonlyArray<string> => {
  if (typeof failure !== "object" || failure === null) return [String(failure)]
  const causeInside =
    "cause" in failure && failure.cause !== undefined && nestedCauses < MAX_NESTED_CAUSES
      ? linesOfFailure(failure.cause, nestedCauses + 1)
      : []
  const [firstCauseLine, ...otherCauseLines] = causeInside
  const causeLines =
    firstCauseLine === undefined ? [] : [`caused by ${firstCauseLine}`, ...otherCauseLines]
  if (isTaggedFailure(failure)) {
    const description = describeError(failure, "named")
    const firstLine =
      description === failure._tag ? failure._tag : `${failure._tag}: ${description}`
    return [firstLine, ...otherFieldLinesOf(failure, description), ...causeLines]
  }
  if (failure instanceof Error) {
    return [`${failure.name}: ${failure.message}`, ...stackLinesOf(failure), ...causeLines]
  }
  return [Formatter.format(failure)]
}

/**
 * A failure in full for the log: the tag, text and fields of one of our errors, or the name, message and
 * stack of any other error, then what caused it.
 */
export const textOfFailure = (failure: unknown): string => linesOfFailure(failure, 0).join("\n")

/** Every failure in an Effect `Cause`, one below the other. */
export const textOfCause = (cause: Cause.Cause<unknown>): string =>
  cause.reasons
    .map((reason) => {
      if (Cause.isFailReason(reason)) return textOfFailure(reason.error)
      if (Cause.isDieReason(reason)) return textOfFailure(reason.defect)
      return "stopped"
    })
    .join("\n")
