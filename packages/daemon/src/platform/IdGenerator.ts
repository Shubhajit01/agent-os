import type { EventId, IdKind, IdPrefix } from "@agent-os/domain"
import { Context, type Effect } from "effect"

type IdOf<K extends IdKind> = `${(typeof IdPrefix)[K]}_${string}`

/**
 * Makes ULID-based IDs. A service (not a free function) so that the simulation suite
 * can make IDs from a seed, and replay stays deterministic.
 */
export class IdGenerator extends Context.Service<
  IdGenerator,
  {
    readonly eventId: Effect.Effect<EventId>
    readonly make: <K extends IdKind>(kind: K) => Effect.Effect<IdOf<K>>
  }
>()("@agent-os/daemon/platform/IdGenerator") {}
