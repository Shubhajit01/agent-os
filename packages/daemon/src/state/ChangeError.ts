import type { CycleDetected, InvalidChange } from "@agent-os/domain"
import type { StateError } from "./Errors.ts"

/** Everything that can fail when the Core applies a change. */
export type ChangeError = InvalidChange | CycleDetected | StateError
