import { DaemonGuiServedRpcs, SetupDaemonGuiServedRpcs } from "@agent-os/protocol"
import { BunHttpServer } from "@effect/platform-bun"
import { Config, Effect, FileSystem, Layer, Option, Path, Redacted, Schema } from "effect"
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import {
  EmbeddedGuiFiles,
  GUI_HANDOVER_ENVIRONMENT,
  GuiOrigin,
  GuiSignIn,
  GuiSignInHandlersLive,
} from "../../gui/index.ts"
import { SetupDaemonHandlersLive } from "../../lifecycle/index.ts"
import { DaemonHandlersForEveryTransport } from "./DaemonHandlersForEveryTransport.ts"
import { LogFailedCalls, LogFailedCallsLive } from "./LogFailedCalls.ts"

/**
 * The GUI server: Bun HTTP on `127.0.0.1` only, on a free port that the OS picks at start. A
 * process started by a restart takes the port of the process before
 * (`GUI_HANDOVER_ENVIRONMENT.guiPort`), so the tab keeps its address.
 * `disablePreemptiveShutdown`: Bun counts an open WebSocket as a request in flight and would wait
 * 20 s for it on stop, so `agent-os daemon stop` with a GUI tab open would be slow.
 */
export const GuiHttpServerBun = Layer.unwrap(
  Effect.map(Config.Port(GUI_HANDOVER_ENVIRONMENT.guiPort).pipe(Config.withDefault(0)), (port) =>
    BunHttpServer.layer({ hostname: "127.0.0.1", port, disablePreemptiveShutdown: true }),
  ),
)

/** `GuiOrigin` from the address the GUI server listens on, such as `http://127.0.0.1:53121`. */
export const GuiOriginFromHttpServer = Layer.effect(
  GuiOrigin,
  HttpServer.addressFormattedWith((origin) => Effect.succeed({ origin })),
)

const SessionRequest = Schema.Struct({ code: Schema.NonEmptyString })

const refuse = (status: 400 | 401 | 403 | 404) => HttpServerResponse.empty({ status })

/** The page may load and connect only to this origin, and no other site may frame it. */
const GUI_PAGE_HEADERS = {
  "content-security-policy":
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
}

/**
 * The build puts a hash of the content in the name of each file under `assets/`, so the browser
 * keeps them. It asks again for every other file, such as the page that names them.
 */
const cacheHeadersOfGuiFile = (pathInGui: string) => ({
  "cache-control": pathInGui.startsWith("assets/")
    ? "public, max-age=31536000, immutable"
    : "no-cache",
})

const NO_GUI_FILES_PAGE =
  "The GUI files are not in this agent-os. Build the binary with `bun run --cwd apps/cli build`, or build them with `bun run --cwd apps/gui build` and set AGENT_OS_GUI_FILES to apps/gui/dist."

/** A file name has a dot (`/assets/app.js`); a page of the app has none (`/tasks`). */
const isAssetPath = (pathname: string) => (pathname.split("/").at(-1) ?? "").includes(".")

/** Where the GUI files are: none, a folder on disk, or inside this binary. */
type GuiFilesPlace =
  | { readonly _tag: "NotInstalled" }
  | {
      readonly _tag: "Installed"
      readonly pathOf: (relativePath: string) => Effect.Effect<Option.Option<string>>
    }

/**
 * A file of the built GUI: from the folder in `AGENT_OS_GUI_FILES`, else from `EmbeddedGuiFiles`.
 * A page path that is not a file gets `index.html`. A missing asset, a path out of the folder, or
 * a dot file gets 404.
 */
const makeGuiFileServer = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const guiFilesFolder = yield* Config.String("AGENT_OS_GUI_FILES").pipe(Config.option)
  const embeddedGuiFiles = yield* Effect.serviceOption(EmbeddedGuiFiles)

  const isFile = (filePath: string) =>
    fileSystem.stat(filePath).pipe(
      Effect.map((info) => info.type === "File"),
      Effect.orElseSucceed(() => false),
    )

  const fileInFolder = (folder: string) => (relativePath: string) =>
    Effect.gen(function* () {
      const requested = path.resolve(folder, relativePath)
      const isInsideFolder = requested.startsWith(folder + path.sep)
      return isInsideFolder && (yield* isFile(requested)) ? Option.some(requested) : Option.none()
    })

  const fileInBinary =
    (pathInBinaryOf: Readonly<Record<string, string>>) => (relativePath: string) =>
      Effect.succeed(
        Option.fromNullishOr(
          Object.hasOwn(pathInBinaryOf, relativePath) ? pathInBinaryOf[relativePath] : undefined,
        ),
      )

  const guiFilesPlace: GuiFilesPlace = Option.isSome(guiFilesFolder)
    ? { _tag: "Installed", pathOf: fileInFolder(path.resolve(guiFilesFolder.value)) }
    : Option.isSome(embeddedGuiFiles)
      ? { _tag: "Installed", pathOf: fileInBinary(embeddedGuiFiles.value.pathInBinaryOf) }
      : { _tag: "NotInstalled" }

  const sendGuiFile = (filePath: string, pathInGui: string) =>
    HttpServerResponse.file(filePath).pipe(
      Effect.map(
        HttpServerResponse.setHeaders({
          ...GUI_PAGE_HEADERS,
          ...cacheHeadersOfGuiFile(pathInGui),
        }),
      ),
      Effect.orElseSucceed(() => refuse(404)),
    )

  return (pathname: string) =>
    Effect.gen(function* () {
      if (guiFilesPlace._tag === "NotInstalled") {
        return HttpServerResponse.text(NO_GUI_FILES_PAGE, { status: 404 })
      }
      const segments = pathname.split("/").filter((segment) => segment !== "")
      if (segments.some((segment) => segment.startsWith("."))) return refuse(404)
      const requested = yield* guiFilesPlace.pathOf(segments.join("/"))
      if (Option.isSome(requested)) return yield* sendGuiFile(requested.value, segments.join("/"))
      if (isAssetPath(pathname)) return refuse(404)
      const indexPage = yield* guiFilesPlace.pathOf("index.html")
      return Option.isSome(indexPage)
        ? yield* sendGuiFile(indexPage.value, "index.html")
        : refuse(404)
    })
})

/**
 * The GUI server's routes, with the RPC WebSocket at `/rpc` (Effect RPC, JSON frames), the
 * sign-in at `POST /session` (gui/README.md), and the built GUI files for any other `GET`.
 * Every request must name our Host, so a DNS rebinding page gets nothing; `/session` and `/rpc`
 * must also come from our Origin.
 */
const serveGuiWithRpcOverWebSocket = <E, R>(
  serveRpcOverWebSocket: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) =>
  Effect.gen(function* () {
    const signIn = yield* GuiSignIn
    const { origin } = yield* GuiOrigin
    const ourHost = new URL(origin).host
    const serveGuiFile = yield* makeGuiFileServer

    const exchangeCodeForSession = (request: HttpServerRequest.HttpServerRequest) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(SessionRequest)),
          Effect.option,
        )
        if (body._tag === "None") return refuse(400)
        return yield* signIn.exchangeCodeForSessionToken(Redacted.make(body.value.code)).pipe(
          Effect.map((token) => HttpServerResponse.jsonUnsafe({ token: Redacted.value(token) })),
          Effect.catchTag("SignInCodeNotValid", () => Effect.succeed(refuse(401))),
        )
      })

    const openRpcWebSocket = (tokenInQuery: string | null) =>
      Effect.gen(function* () {
        if (tokenInQuery === null) return refuse(401)
        const tokenIsValid = yield* signIn.isSessionTokenValid(Redacted.make(tokenInQuery))
        if (!tokenIsValid) return refuse(401)
        return yield* serveRpcOverWebSocket
      })

    const answerGuiRequest = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      if (request.headers.host !== ourHost) return refuse(403)
      const url = new URL(request.url, origin)
      const comesFromOurPage = request.headers.origin === origin
      if (url.pathname === "/session" && request.method === "POST") {
        return comesFromOurPage ? yield* exchangeCodeForSession(request) : refuse(403)
      }
      if (url.pathname === "/rpc" && request.method === "GET") {
        return comesFromOurPage
          ? yield* openRpcWebSocket(url.searchParams.get("token"))
          : refuse(403)
      }
      if (request.method === "GET") return yield* serveGuiFile(url.pathname)
      return refuse(404)
    })

    return HttpServer.serve(Effect.interruptible(answerGuiRequest))
  })

/**
 * The daemon's local API for the GUI over the GUI server. The handlers are the ones the Unix
 * socket serves; `DaemonGuiServedRpcs` leaves out `rpcsTheGuiNeverGets`.
 */
export const DaemonServerWebSocket = Layer.unwrap(
  Effect.flatMap(
    RpcServer.toHttpEffectWebsocket(DaemonGuiServedRpcs.middleware(LogFailedCalls)),
    serveGuiWithRpcOverWebSocket,
  ),
).pipe(
  Layer.provide(LogFailedCallsLive),
  Layer.provide(DaemonHandlersForEveryTransport),
  Layer.provide(RpcSerialization.layerJson),
)

/**
 * What a daemon in setup mode serves to the GUI over the same GUI server (D7): setup and the
 * tool check (`SetupDaemonGuiServedRpcs`). The sign-in is the same.
 */
export const SetupDaemonServerWebSocket = Layer.unwrap(
  Effect.flatMap(
    RpcServer.toHttpEffectWebsocket(SetupDaemonGuiServedRpcs.middleware(LogFailedCalls)),
    serveGuiWithRpcOverWebSocket,
  ),
).pipe(
  Layer.provide(LogFailedCallsLive),
  Layer.provide(Layer.mergeAll(SetupDaemonHandlersLive, GuiSignInHandlersLive)),
  Layer.provide(RpcSerialization.layerJson),
)
