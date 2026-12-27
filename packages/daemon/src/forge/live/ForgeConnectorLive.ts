import type { ForgeConnection, ForgeHealth, ForgeStatus } from "@agent-os/domain"
import { DateTime, Effect, Layer, Option, type Redacted, Result } from "effect"
import { ForgeAlreadyConnected, ForgeAuthFailed, ForgeUnreachable } from "../Errors.ts"
import {
  ForgeConnectionStore,
  type SavedConnection,
  savedConnection,
} from "../ForgeConnectionStore.ts"
import { ForgeConnector } from "../ForgeConnector.ts"
import { ForgeHealthCheck } from "../ForgeHealthCheck.ts"
import { LocalForge } from "../LocalForge.ts"

/**
 * The forge connection use case (journey step 3). See `ForgeConnector` for what each method
 * does; the rules here:
 * - A connection is saved only after a health check passes (reachable and authenticated).
 * - One forge per device: another target while connected is `ForgeAlreadyConnected`.
 *   The same external URL again replaces the token (token rotation).
 * - Managed: the saved token is reused while Gitea still accepts it; else a new one is made.
 * - `status` and `startConnectedForge` never fail on forge problems: they show them in `health`.
 */
export const ForgeConnectorLive = Layer.effect(
  ForgeConnector,
  Effect.gen(function* () {
    const store = yield* ForgeConnectionStore
    const health = yield* ForgeHealthCheck
    const localForge = yield* LocalForge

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
        const { url } = yield* localForge.start
        // Reuse the saved token while Gitea still accepts it.
        if (Option.isSome(saved) && saved.value.connection.url === url) {
          const again = yield* check(url, Option.some(saved.value.token))
          if (again.reachable && again.authenticated && again.user !== undefined) {
            const connection = { ...saved.value.connection, user: again.user }
            return yield* save(connection, saved.value.token, again)
          }
        }
        const issued = yield* localForge.issueToken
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
      }).pipe(Effect.map((s): ForgeStatus => ({ ...s, localForge: "running" })))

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

    const localForgeState = localForge.state.pipe(Effect.option)

    const statusOf = (saved: SavedConnection) =>
      Effect.gen(function* () {
        const { connection, token } = saved
        const state = connection.mode === "managed" ? yield* localForgeState : Option.none()
        const h = yield* check(connection.url, Option.some(token))
        return {
          connection,
          health: h,
          ...(Option.isSome(state) ? { localForge: state.value } : {}),
        } satisfies ForgeStatus
      })

    /** It also waits for a local Gitea that is still starting. */
    const startLocalForge = localForge.start.pipe(
      Effect.tapError((e) => Effect.logWarning(`local forge did not start: ${e.reason}`)),
      Effect.result,
    )

    const startLocalForgeThenGiveStatus = (saved: SavedConnection) =>
      Effect.gen(function* () {
        const started = yield* startLocalForge
        const status = yield* statusOf(saved)
        if (Result.isSuccess(started) || status.health.reachable) return status
        const health = { ...status.health, problem: started.failure.reason }
        return { ...status, health } satisfies ForgeStatus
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

      status: Effect.flatMap(savedConnection(store), statusOf),

      startConnectedForge: Effect.gen(function* () {
        const saved = yield* store.get
        if (Option.isNone(saved)) return Option.none()
        const status =
          saved.value.connection.mode === "managed"
            ? yield* startLocalForgeThenGiveStatus(saved.value)
            : yield* statusOf(saved.value)
        if (status.health.problem !== undefined) {
          yield* Effect.logWarning(`forge ${status.connection.url}: ${status.health.problem}`)
        } else {
          yield* Effect.logInfo(`The forge answers at ${status.connection.url}`)
        }
        return Option.some(status)
      }).pipe(
        Effect.catch((e) =>
          Effect.as(Effect.logWarning(`forge check on start failed: ${e.reason}`), Option.none()),
        ),
        Effect.withSpan("ForgeConnector.startConnectedForge"),
      ),

      disconnect: Effect.gen(function* () {
        const saved = yield* savedConnection(store)
        yield* store.remove
        if (saved.connection.mode === "managed") yield* localForge.stop
      }),
    })
  }),
)
