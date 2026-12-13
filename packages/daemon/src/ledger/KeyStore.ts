import type { KeyId } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { KeyStoreError, UnknownKey } from "./Errors.ts"

/**
 * Holds the signing key of this daemon and the public keys a project trusts.
 * OPEN (Phase 2): one key per daemon, or one per user with daemon sub-keys.
 * The interface hides that choice: callers only ask for "the active key".
 */
export class KeyStore extends Context.Service<
  KeyStore,
  {
    readonly activeKeyId: Effect.Effect<KeyId, KeyStoreError>
    readonly publicKey: (keyId: KeyId) => Effect.Effect<Uint8Array, UnknownKey>
    /** Signs bytes with the active private key. The private key never leaves the store. */
    readonly sign: (bytes: Uint8Array) => Effect.Effect<Uint8Array, KeyStoreError>
  }
>()("@agent-os/daemon/ledger/KeyStore") {}
