import { Schema } from "effect"

/** A failure the API shows to the user. Domain errors map to it at the edge. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  code: Schema.String,
  message: Schema.String,
}) {}

/** A daemon error: a tag, and a message that can be empty. */
export interface TaggedFailure {
  readonly _tag: string
  readonly message: string
}

/**
 * How `describeError` names the text fields of an error with no message, reason or stderr:
 * `values` gives the values only ("http://127.0.0.1:3330"), `named` gives each field name and
 * value ("remote agent-os, url http://..."). The CLI shows these texts as they are.
 */
export type FieldStyle = "values" | "named"

/**
 * An error in words for the user. Never a secret: errors never hold one. In order:
 * its own message; its `reason` (after its `step`, when there is one); its `stderr`;
 * its other text fields (see `FieldStyle`); its tag.
 */
export const describeError = (e: TaggedFailure, style: FieldStyle): string => {
  if (e.message) return e.message
  const fields = e as unknown as Record<string, unknown>
  if (typeof fields.reason === "string") {
    return typeof fields.step === "string" ? `${fields.step}: ${fields.reason}` : fields.reason
  }
  if (typeof fields.stderr === "string" && fields.stderr !== "") return fields.stderr
  const values = Object.entries(fields)
    .filter(([k, v]) => k !== "_tag" && typeof v === "string")
    .map(([k, v]) => (style === "named" ? `${k} ${v}` : String(v)))
  return values.length > 0 ? values.join(", ") : e._tag
}

/** A daemon error at the RPC edge: `code` is its tag (the CLI picks the next step by it). */
export const toApiError = (e: TaggedFailure, style: FieldStyle): ApiError =>
  new ApiError({ code: e._tag, message: describeError(e, style) })
