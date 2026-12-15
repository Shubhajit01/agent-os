import { Schema } from "effect"

export class ProjectionError extends Schema.TaggedError<ProjectionError>()("ProjectionError", {
  reason: Schema.String,
}) {}

/** The cache differs from a fresh replay (invariant 6 check). */
export class ReplayMismatch extends Schema.TaggedError<ReplayMismatch>()("ReplayMismatch", {
  project: Schema.String,
  detail: Schema.String,
}) {}

export class BackupError extends Schema.TaggedError<BackupError>()("BackupError", {
  project: Schema.String,
  reason: Schema.String,
}) {}

/** The project has no backup yet. */
export class BackupNotFound extends Schema.TaggedError<BackupNotFound>()("BackupNotFound", {
  project: Schema.String,
}) {}
