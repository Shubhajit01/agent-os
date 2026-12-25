import { GuiSignInRpcs } from "@agent-os/protocol"
import { BunSocket } from "@effect/platform-bun"
import { Effect, Layer, type Redacted } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { DeviceGuard, Home, makeHome, SetupDaemonFolder } from "../../device/index.ts"
import { BrowserOpener } from "../../gui/index.ts"
import { DaemonProcess } from "../DaemonProcess.ts"
import { GuiLauncher, type GuiOpened, SignInLinkNotCreated } from "../GuiLauncher.ts"

/** Asks the daemon on `socketPath` for a sign-in link. */
const createSignInLinkAt = (socketPath: string) =>
  Effect.flatMap(RpcClient.make(GuiSignInRpcs), (client) => client["gui.createSignInLink"]()).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socketPath })),
      ),
    ),
    Effect.map(({ url }) => url),
    Effect.mapError((e) => new SignInLinkNotCreated({ reason: e.message })),
  )

/** Needs DaemonProcess, BrowserOpener, DeviceGuard, Home, SetupDaemonFolder and Path. */
export const GuiLauncherLive = Layer.effect(
  GuiLauncher,
  Effect.gen(function* () {
    const daemonProcess = yield* DaemonProcess
    const browserOpener = yield* BrowserOpener
    const guard = yield* DeviceGuard
    const home = yield* Home
    const setupDaemon = yield* makeHome((yield* SetupDaemonFolder).path)

    /** The socket of a daemon that answers now: the full daemon, or the setup daemon. */
    const startDaemonForGui = Effect.gen(function* () {
      if ((yield* guard.state) === "ready") {
        yield* daemonProcess.start
        return home.socketPath
      }
      yield* daemonProcess.startSetupDaemon
      return setupDaemon.socketPath
    })

    const openSignInLink = (signInLink: Redacted.Redacted<string>) =>
      browserOpener.openInBrowser(signInLink).pipe(
        Effect.as<GuiOpened>({ _tag: "OpenedInBrowser" }),
        Effect.catchTag("BrowserNotOpened", ({ reason }) =>
          Effect.succeed<GuiOpened>({ _tag: "BrowserNotOpened", reason, signInLink }),
        ),
      )

    return GuiLauncher.of({
      openGui: startDaemonForGui.pipe(
        Effect.flatMap(createSignInLinkAt),
        Effect.flatMap(openSignInLink),
      ),
    })
  }),
)
