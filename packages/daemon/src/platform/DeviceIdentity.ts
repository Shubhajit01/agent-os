import type { DeviceId } from "@agent-os/domain"
import { Context } from "effect"

/**
 * The identity of this daemon's device. Made once on first start, then reused.
 * Journey step 2. The signing key is not here: see ledger/KeyStore.
 */
export class DeviceIdentity extends Context.Service<
  DeviceIdentity,
  { readonly deviceId: DeviceId; readonly createdAt: Date }
>()("@agent-os/daemon/platform/DeviceIdentity") {}
