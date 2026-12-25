import { ForgeUrl } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { Redacted, Schema } from "effect"
import { type Accessor, createSignal } from "solid-js"

/** Which forge the user picks in setup: one Agent OS runs, or their own Gitea. */
export type ForgeKind = "Managed" | "External"

export interface ForgeChoice {
  readonly kind: Accessor<ForgeKind>
  readonly pickKind: (kind: ForgeKind) => void
  readonly address: Accessor<string>
  readonly setAddress: (address: string) => void
  readonly token: Accessor<string>
  readonly setToken: (token: string) => void
  /** The address is not one the forge step accepts, such as `https://host` with no slash at the end. */
  readonly addressIsInvalid: Accessor<boolean>
  /** The target for `forge.setup`, or `undefined` while their own Gitea lacks a valid address or a token. */
  readonly target: Accessor<ForgeTarget | undefined>
}

/** The forge step's form. The token stays in memory only and goes out as a `Redacted`. */
export function createForgeChoice(): ForgeChoice {
  const [kind, pickKind] = createSignal<ForgeKind>("Managed")
  const [address, setAddress] = createSignal("")
  const [token, setToken] = createSignal("")
  const isForgeUrl = Schema.is(ForgeUrl)
  const addressIsInvalid = () => address().trim() !== "" && !isForgeUrl(address().trim())
  const target = (): ForgeTarget | undefined => {
    if (kind() === "Managed") return { _tag: "Managed" }
    const url = address().trim()
    if (!isForgeUrl(url) || token() === "") return undefined
    return { _tag: "External", url, token: Redacted.make(token()) }
  }
  return { kind, pickKind, address, setAddress, token, setToken, addressIsInvalid, target }
}
