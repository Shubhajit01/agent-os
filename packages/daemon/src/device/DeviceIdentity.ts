import type { DeviceId } from "@agent-os/domain"
import { Context } from "effect"

/**
 * The identity of this daemon's device. Made once on first start, then reused.
 * Journey step 2. The signing key is not here: see ledger/KeyStore.
 * `name` is what the user sees and uses to tell devices apart (e.g. "mbp", "ec2-build").
 */
export class DeviceIdentity extends Context.Service<
  DeviceIdentity,
  { readonly deviceId: DeviceId; readonly name: string; readonly createdAt: Date }
>()("@agent-os/daemon/platform/DeviceIdentity") {}
