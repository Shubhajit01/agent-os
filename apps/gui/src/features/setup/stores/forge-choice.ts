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
  /** The address is not one that the forge accepts, such as `https://host` with no slash at the end. */
  readonly addressIsInvalid: Accessor<boolean>
  /** Their own Gitea, or `undefined` while it lacks a valid address or a token. */
  readonly ownGitea: Accessor<ForgeTarget | undefined>
  /** The picked kind as a target, `undefined` like `ownGitea`. */
  readonly target: Accessor<ForgeTarget | undefined>
}

/** The forge part of the Setup page. The token stays in memory only and goes out as a `Redacted`. */
export function createForgeChoice(): ForgeChoice {
  const [kind, pickKind] = createSignal<ForgeKind>("Managed")
  const [address, setAddress] = createSignal("")
  const [token, setToken] = createSignal("")
  const isForgeUrl = Schema.is(ForgeUrl)
  const addressIsInvalid = () => address().trim() !== "" && !isForgeUrl(address().trim())
  const ownGitea = (): ForgeTarget | undefined => {
    const url = address().trim()
    if (!isForgeUrl(url) || token() === "") return undefined
    return { _tag: "External", url, token: Redacted.make(token()) }
  }
  const target = (): ForgeTarget | undefined =>
    kind() === "Managed" ? { _tag: "Managed" } : ownGitea()
  return {
    kind,
    pickKind,
    address,
    setAddress,
    token,
    setToken,
    addressIsInvalid,
    ownGitea,
    target,
  }
}
