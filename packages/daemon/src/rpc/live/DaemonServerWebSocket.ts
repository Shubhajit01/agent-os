import { DaemonGuiServedRpcs } from "@agent-os/protocol"
import { BunHttpServer } from "@effect/platform-bun"
import { Effect, Layer, Redacted, Schema } from "effect"
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { GuiOrigin, GuiSignIn } from "../../gui/index.ts"
import { DaemonHandlersForEveryTransport } from "./DaemonHandlersForEveryTransport.ts"

/**
 * The GUI server: Bun HTTP on `127.0.0.1` only, on a free port that the OS picks at start.
 * `disablePreemptiveShutdown`: Bun counts an open WebSocket as a request in flight and would wait
 * 20 s for it on stop, so `agent-os daemon stop` with a GUI tab open would be slow.
 */
export const GuiHttpServerBun = BunHttpServer.layer({
  hostname: "127.0.0.1",
  port: 0,
  disablePreemptiveShutdown: true,
})

/** `GuiOrigin` from the address the GUI server listens on, such as `http://127.0.0.1:53121`. */
export const GuiOriginFromHttpServer = Layer.effect(
  GuiOrigin,
  HttpServer.addressFormattedWith((origin) => Effect.succeed({ origin })),
)

const SessionRequest = Schema.Struct({ code: Schema.NonEmptyString })

const refuse = (status: 400 | 401 | 403 | 404) => HttpServerResponse.empty({ status })

/**
 * The daemon's local API for the GUI, over a WebSocket at `/rpc` (Effect RPC, JSON frames), and
 * the sign-in at `POST /session` (gui/README.md). Every request must name our Host, so a DNS
 * rebinding page gets nothing; `/session` and `/rpc` must also come from our Origin. The handlers
 * are the ones the Unix socket serves; `DaemonGuiServedRpcs` leaves out `rpcsTheGuiNeverGets`.
 */
export const DaemonServerWebSocket = Layer.unwrap(
  Effect.gen(function* () {
    const signIn = yield* GuiSignIn
    const { origin } = yield* GuiOrigin
    const ourHost = new URL(origin).host
    const serveRpcOverWebSocket = yield* RpcServer.toHttpEffectWebsocket(DaemonGuiServedRpcs)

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
      return refuse(404)
    })

    return HttpServer.serve(Effect.interruptible(answerGuiRequest))
  }),
).pipe(Layer.provide(DaemonHandlersForEveryTransport), Layer.provide(RpcSerialization.layerJson))
