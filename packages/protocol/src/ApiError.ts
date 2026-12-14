import { Schema } from "effect"

/** A failure the API shows to the user. Domain errors map to it at the edge. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  code: Schema.String,
  message: Schema.String,
}) {}
