import { Schema } from "effect"

/**
 * The forge connection of this device (journey step 3, slice 2).
 * The forge is the durable source of truth (ADR-6). Phase 1 uses a local Gitea (ADR-7).
 * The token is never part of these schemas: it lives in the daemon's SecretStore.
 */

/** Forge kinds the daemon has an adapter for. Phase 1 connects Gitea only. */
export const ForgeProvider = Schema.Literals(["gitea", "github"])
export type ForgeProvider = typeof ForgeProvider.Type

/**
 * Who runs the forge server.
 * - `managed`: Agent OS runs Gitea in a Docker container on this device and made its token.
 * - `external`: the user runs the server (on this device or not) and gave a URL and a token.
 */
export const ForgeMode = Schema.Literals(["managed", "external"])
export type ForgeMode = typeof ForgeMode.Type

/** An http(s) URL without a trailing slash, such as `http://127.0.0.1:3330`. */
export const ForgeUrl = Schema.String.check(
  Schema.isPattern(/^https?:\/\/[^\s/]+(\/[^\s]*[^\s/])?$/),
)
export type ForgeUrl = typeof ForgeUrl.Type

/** What the device config stores about its forge (`~/.agent-os/forge.json`). No secret. */
export const ForgeConnection = Schema.Struct({
  provider: ForgeProvider,
  mode: ForgeMode,
  url: ForgeUrl,
  /** The forge user that owns the token, such as `agent-os`. */
  user: Schema.NonEmptyString,
  connectedAt: Schema.DateTimeUtcFromString,
})
export type ForgeConnection = typeof ForgeConnection.Type

/**
 * The result of one live check of a forge: can the daemon reach it, and does the token work.
 * A check never fails: a problem is a value here, so `status` can always show it.
 */
export const ForgeHealth = Schema.Struct({
  reachable: Schema.Boolean,
  /** True only when the forge accepted the token. */
  authenticated: Schema.Boolean,
  serverVersion: Schema.optionalKey(Schema.String),
  /** The user the token belongs to, when `authenticated`. */
  user: Schema.optionalKey(Schema.String),
  /** What went wrong, in words for the user, when not reachable or not authenticated. */
  problem: Schema.optionalKey(Schema.String),
  checkedAt: Schema.DateTimeUtcFromString,
})
export type ForgeHealth = typeof ForgeHealth.Type

/** The state of the forge container that Agent OS runs in managed mode. */
export const LocalForgeContainerState = Schema.Literals([
  "absent", // Agent OS has not made the container yet
  "stopped", // the container exists and is not running
  "running",
])
export type LocalForgeContainerState = typeof LocalForgeContainerState.Type

/** What `agent-os forge status` shows: the saved connection and its live health. */
export const ForgeStatus = Schema.Struct({
  connection: ForgeConnection,
  health: ForgeHealth,
  /** Only in managed mode. */
  container: Schema.optionalKey(LocalForgeContainerState),
})
export type ForgeStatus = typeof ForgeStatus.Type
