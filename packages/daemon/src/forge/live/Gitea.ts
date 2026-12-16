import { Gitea } from "@agent-os/gitea-client"
import { Option, Redacted } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"

/**
 * A Gitea client (the generated `@agent-os/gitea-client`) for one forge URL. With a token, each
 * call sends `Authorization: token <token>`. `Authorization` is in Effect's redacted header
 * names (the default), so traces and logs show `<redacted>`.
 */
export const giteaClient = (
  http: HttpClient.HttpClient,
  url: string,
  token: Option.Option<Redacted.Redacted<string>>,
) =>
  Gitea.make(
    http.pipe(
      HttpClient.mapRequest((request) => {
        const based = HttpClientRequest.prependUrl(request, `${url}/api/v1`)
        return Option.isSome(token)
          ? HttpClientRequest.setHeader(
              based,
              "authorization",
              `token ${Redacted.value(token.value)}`,
            )
          : based
      }),
    ),
  )

/**
 * What went wrong with one Gitea call, before each service puts it in its own words.
 * Never holds a header, so never the token.
 */
export type GiteaFailure =
  /** The call's time limit ended. */
  | { readonly _tag: "Timeout" }
  /** The answer is not what Gitea sends (`SchemaError`). */
  | { readonly _tag: "BadAnswer" }
  /**
   * An HTTP status that is not success. `documented`: the generated client names this status
   * for the operation (its error `_tag` is the status, such as "409").
   */
  | { readonly _tag: "Status"; readonly status: number; readonly documented: boolean }
  /** No HTTP answer (`HttpClientError` with another reason); `text` is that reason's tag. */
  | { readonly _tag: "NoAnswer"; readonly text: string }
  /** Anything else: its tag, or the value as text. */
  | { readonly _tag: "Other"; readonly text: string }

export const giteaFailure = (e: unknown): GiteaFailure => {
  if (typeof e !== "object" || e === null || !("_tag" in e)) {
    return { _tag: "Other", text: String(e) }
  }
  const tag = String(e._tag)
  if (tag === "TimeoutError") return { _tag: "Timeout" }
  if (tag === "SchemaError") return { _tag: "BadAnswer" }
  if (/^\d{3}$/.test(tag)) return { _tag: "Status", status: Number(tag), documented: true }
  if ("reason" in e && typeof e.reason === "object" && e.reason !== null && "_tag" in e.reason) {
    const reason = e.reason as { _tag: string; response?: { status: number } }
    if (reason._tag === "StatusCodeError" && reason.response !== undefined) {
      return { _tag: "Status", status: reason.response.status, documented: false }
    }
    return { _tag: "NoAnswer", text: reason._tag }
  }
  return { _tag: "Other", text: tag }
}
