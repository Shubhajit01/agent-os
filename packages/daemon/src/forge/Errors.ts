import { Schema } from "effect"

/**
 * Errors of the forge connection (slice 2). Each one says what the user can do next;
 * the RPC edge maps them to `ApiError` with `code` = the tag, and the CLI explains the code.
 */

/** The `forge` row or the token cannot be read or written. */
export class ForgeConnectionStoreError extends Schema.TaggedError<ForgeConnectionStoreError>()(
  "ForgeConnectionStoreError",
  {
    reason: Schema.String,
  },
) {}

/** The device is already connected to another forge. Run `agent-os forge disconnect` first. */
export class ForgeAlreadyConnected extends Schema.TaggedError<ForgeAlreadyConnected>()(
  "ForgeAlreadyConnected",
  { url: Schema.String },
) {}

/** `status` or `disconnect` when no forge is connected. Run `agent-os forge setup`. */
export class ForgeNotConnected extends Schema.TaggedError<ForgeNotConnected>()(
  "ForgeNotConnected",
  {},
) {}

/** A step of the local Gitea failed (download, verify, configure, start, wait for ready, make user or token). */
export class LocalForgeError extends Schema.TaggedError<LocalForgeError>()("LocalForgeError", {
  step: Schema.Literals([
    "download",
    "verify",
    "configure",
    "start",
    "ready",
    "user",
    "token",
    "stop",
    "remove",
  ]),
  reason: Schema.String,
}) {}

/** Setup found no forge at the URL. Nothing was saved. */
export class ForgeUnreachable extends Schema.TaggedError<ForgeUnreachable>()("ForgeUnreachable", {
  url: Schema.String,
  reason: Schema.String,
}) {}

/** The forge answered but did not accept the token. Nothing was saved. */
export class ForgeAuthFailed extends Schema.TaggedError<ForgeAuthFailed>()("ForgeAuthFailed", {
  url: Schema.String,
  reason: Schema.String,
}) {}
