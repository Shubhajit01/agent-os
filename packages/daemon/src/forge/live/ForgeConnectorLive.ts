import type { ForgeConnection, ForgeHealth, ForgeStatus } from "@agent-os/domain"
import { DateTime, Effect, Layer, Option, type Redacted } from "effect"
import { ToolProbe } from "../../lifecycle/index.ts"
import {
  DockerUnavailable,
  ForgeAlreadyConnected,
  ForgeAuthFailed,
  ForgeNotConnected,
  ForgeUnreachable,
} from "../Errors.ts"
import { ForgeConnectionStore, type SavedConnection } from "../ForgeConnectionStore.ts"
import { ForgeConnector } from "../ForgeConnector.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { LocalForgeContainer } from "../LocalForgeContainer.ts"

/**
 * The forge connection use case (journey step 3). See `ForgeConnector` for what each method
 * does; the rules here:
 * - A connection is saved only after a health check passes (reachable and authenticated).
 * - One forge per device: another target while connected is `ForgeAlreadyConnected`.
 *   The same external URL again replaces the token (token rotation).
 * - Managed: the saved token is reused while Gitea still accepts it; else a new one is made.
 * - `status` and `ensureOnStart` never fail on forge problems: they show them in `health`.
 */
export const ForgeConnectorLive = Layer.effect(
  ForgeConnector,
  Effect.gen(function* () {
    const store = yield* ForgeConnectionStore
    const health = yield* ForgeHealthCheck
    const container = yield* LocalForgeContainer
    const tools = yield* ToolProbe

    const check = (url: string, token: Option.Option<Redacted.Redacted<string>>) =>
      health.check({ provider: "gitea", url, token })

    /** Fails unless the check is reachable and authenticated. */
    const mustPass = (url: string, h: ForgeHealth) =>
      !h.reachable
        ? Effect.fail(new ForgeUnreachable({ url, reason: h.problem ?? "no answer" }))
        : !h.authenticated || h.user === undefined
          ? Effect.fail(new ForgeAuthFailed({ url, reason: h.problem ?? "token refused" }))
          : Effect.succeed(h.user)

    const save = (connection: ForgeConnection, token: Redacted.Redacted<string>, h: ForgeHealth) =>
      Effect.as(store.save({ connection, token }), { connection, health: h })

    /** Keeps the first connect time when the same forge is connected again. */
    const connectedAt = (saved: Option.Option<SavedConnection>) =>
      Option.isSome(saved) ? Effect.succeed(saved.value.connection.connectedAt) : DateTime.now

    const connectManaged = (saved: Option.Option<SavedConnection>) =>
      Effect.gen(function* () {
        const docker = yield* tools.find("docker")
        if (docker.path === undefined) {
          return yield* new DockerUnavailable({ reason: "the docker command is not installed" })
        }
        const { url } = yield* container.start
        // Reuse the saved token while Gitea still accepts it.
        if (Option.isSome(saved) && saved.value.connection.url === url) {
          const again = yield* check(url, Option.some(saved.value.token))
          if (again.reachable && again.authenticated && again.user !== undefined) {
            const connection = { ...saved.value.connection, user: again.user }
            return yield* save(connection, saved.value.token, again)
          }
        }
        const issued = yield* container.issueToken
        const h = yield* check(url, Option.some(issued.token))
        const user = yield* mustPass(url, h)
        const at = yield* connectedAt(Option.filter(saved, (s) => s.connection.url === url))
        const connection: ForgeConnection = {
          provider: "gitea",
          mode: "managed",
          url,
          user,
          connectedAt: at,
        }
        return yield* save(connection, issued.token, h)
      }).pipe(Effect.map((s): ForgeStatus => ({ ...s, container: "running" })))

    const connectExternal = (
      saved: Option.Option<SavedConnection>,
      url: string,
      token: Redacted.Redacted<string>,
    ) =>
      Effect.gen(function* () {
        const h = yield* check(url, Option.some(token))
        const user = yield* mustPass(url, h)
        const connection: ForgeConnection = {
          provider: "gitea",
          mode: "external",
          url,
          user,
          connectedAt: yield* connectedAt(saved),
        }
        return (yield* save(connection, token, h)) satisfies ForgeStatus
      })

    const containerState = container.state.pipe(Effect.option)

    const statusOf = (saved: SavedConnection) =>
      Effect.gen(function* () {
        const { connection, token } = saved
        const state = connection.mode === "managed" ? yield* containerState : Option.none()
        const h = yield* check(connection.url, Option.some(token))
        return {
          connection,
          health: h,
          ...(Option.isSome(state) ? { container: state.value } : {}),
        } satisfies ForgeStatus
      })

    return ForgeConnector.of({
      connect: ({ target }) =>
        Effect.gen(function* () {
          const saved = yield* store.get
          if (Option.isSome(saved)) {
            const now = saved.value.connection
            const same =
              target._tag === "Managed"
                ? now.mode === "managed"
                : now.mode === "external" && now.url === target.url
            if (!same) return yield* new ForgeAlreadyConnected({ url: now.url })
          }
          return target._tag === "Managed"
            ? yield* connectManaged(saved)
            : yield* connectExternal(saved, target.url, target.token)
        }).pipe(Effect.withSpan("ForgeConnector.connect", { attributes: { target: target._tag } })),

      status: Effect.gen(function* () {
        const saved = yield* store.get
        if (Option.isNone(saved)) return yield* new ForgeNotConnected()
        return yield* statusOf(saved.value)
      }),

      ensureOnStart: Effect.gen(function* () {
        const saved = yield* store.get
        if (Option.isNone(saved)) return Option.none()
        if (saved.value.connection.mode === "managed") {
          const state = yield* containerState
          if (Option.isNone(state) || state.value !== "running") {
            yield* container.start.pipe(
              Effect.tapError((e) =>
                Effect.logWarning(`forge container did not start: ${e.reason}`),
              ),
              Effect.ignore,
            )
          }
        }
        const status = yield* statusOf(saved.value)
        if (status.health.problem !== undefined) {
          yield* Effect.logWarning(`forge ${status.connection.url}: ${status.health.problem}`)
        }
        return Option.some(status)
      }).pipe(
        Effect.catch((e) =>
          Effect.as(Effect.logWarning(`forge check on start failed: ${e.reason}`), Option.none()),
        ),
        Effect.withSpan("ForgeConnector.ensureOnStart"),
      ),

      disconnect: Effect.gen(function* () {
        const saved = yield* store.get
        if (Option.isNone(saved)) return yield* new ForgeNotConnected()
        yield* store.remove
        if (saved.value.connection.mode === "managed") yield* container.stop
      }),
    })
  }),
)
