import { Schema } from "effect"
import { DeviceId, UserId } from "./Ids.ts"

/** Who caused an event: a person, or a daemon acting for the Core. */
export const Actor = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("user"), id: UserId }),
  Schema.Struct({ kind: Schema.Literal("daemon"), id: DeviceId }),
])
export type Actor = typeof Actor.Type
