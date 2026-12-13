import type { ForgeHealth, ForgeProvider } from "@agent-os/domain"
import { Context, type Effect, type Option, type Redacted } from "effect"

/**
 * Checks one forge over its HTTP API. Never fails: a problem is in `ForgeHealth.problem`.
 * Gitea (Layer after approval: `ForgeHealthCheckLive`, Effect `HttpClient`, 5 s limit per call):
 * 1. `GET /api/v1/version` with no token: `reachable` and `serverVersion`.
 * 2. `GET /api/v1/user` with `Authorization: token <token>`: `authenticated` and `user`.
 * With `token` = `None`, it does step 1 only (wait for a new local Gitea to be ready).
 * The `Authorization` header stays in Effect's redacted header names, so traces and logs
 * never show the token.
 */
export class ForgeHealthCheck extends Context.Service<
  ForgeHealthCheck,
  {
    readonly check: (input: {
      readonly provider: ForgeProvider
      readonly url: string
      readonly token: Option.Option<Redacted.Redacted<string>>
    }) => Effect.Effect<ForgeHealth>
  }
>()("@agent-os/daemon/forge/ForgeHealthCheck") {}
