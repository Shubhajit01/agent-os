import type { ForgeCheck, ForgeProvider } from "@agent-os/domain"
import { Context, type Effect, type Option, type Redacted } from "effect"

/**
 * Checks one forge over its HTTP API. Never fails: a problem is in `ForgeCheck.problem`.
 * Gitea (Layer after approval: `ForgeProbeLive`, Effect `HttpClient`, 5 s limit per call):
 * 1. `GET /api/v1/version` with no token: `reachable` and `serverVersion`.
 * 2. `GET /api/v1/user` with `Authorization: token <token>`: `authenticated` and `user`.
 * With `token` = `None`, it does step 1 only (wait for a new local Gitea to be ready).
 * The `Authorization` header stays in Effect's redacted header names, so traces and logs
 * never show the token.
 */
export class ForgeProbe extends Context.Service<
  ForgeProbe,
  {
    readonly check: (input: {
      readonly provider: ForgeProvider
      readonly url: string
      readonly token: Option.Option<Redacted.Redacted<string>>
    }) => Effect.Effect<ForgeCheck>
  }
>()("@agent-os/daemon/forge/ForgeProbe") {}
