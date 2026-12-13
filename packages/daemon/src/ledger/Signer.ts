import type { InvalidEvent, SignedEvent, UnsignedEvent } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { KeyStoreError, SignatureInvalid, UnknownKey } from "./Errors.ts"

/**
 * Signs and verifies events. The signature covers the event without `sig`,
 * serialized as RFC 8785 canonical JSON, with ed25519 (invariant 5).
 */
export class Signer extends Context.Service<
  Signer,
  {
    readonly sign: (event: UnsignedEvent) => Effect.Effect<SignedEvent, KeyStoreError>
    readonly verify: (
      event: SignedEvent,
    ) => Effect.Effect<void, SignatureInvalid | UnknownKey | InvalidEvent>
  }
>()("@agent-os/daemon/ledger/Signer") {}
