import { Clock, Config, Duration, Effect, Layer, Option, Redacted, Ref } from "effect"
import {
  GUI_HANDOVER_ENVIRONMENT,
  GuiSignIn,
  SIGN_IN_CODE_LIFETIME,
  SignInCodeNotValid,
} from "../GuiSignIn.ts"

const RANDOM_BYTES_IN_A_SECRET = 32

const createRandomSecret = Effect.sync(() => {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(RANDOM_BYTES_IN_A_SECRET))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
})

/** Takes the same time for any two strings of one length, so the time tells nothing. */
const areEqualInConstantTime = (left: string, right: string) => {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return difference === 0
}

/**
 * `GuiSignIn` in daemon memory: a restart ends every code and session. A process started by a
 * restart accepts the handover code from its environment (`GUI_HANDOVER_ENVIRONMENT.signInCode`).
 */
export const GuiSignInMemory = Layer.effect(
  GuiSignIn,
  Effect.gen(function* () {
    const expiryTimeByCode = yield* Ref.make(new Map<string, number>())
    const sessionTokens = yield* Ref.make(new Set<string>())
    const handoverCode = yield* Config.option(Config.Redacted(GUI_HANDOVER_ENVIRONMENT.signInCode))

    const removeExpiredCodes = (now: number) =>
      Ref.update(expiryTimeByCode, (codes) => {
        const stillValid = new Map<string, number>()
        for (const [code, expiresAt] of codes) if (expiresAt > now) stillValid.set(code, expiresAt)
        return stillValid
      })

    const acceptCodeOnce = (code: string) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        yield* removeExpiredCodes(now)
        const expiresAt = now + Duration.toMillis(SIGN_IN_CODE_LIFETIME)
        yield* Ref.update(expiryTimeByCode, (codes) => new Map(codes).set(code, expiresAt))
      })

    if (Option.isSome(handoverCode)) yield* acceptCodeOnce(Redacted.value(handoverCode.value))

    const createSignInCode = Effect.gen(function* () {
      const code = yield* createRandomSecret
      yield* acceptCodeOnce(code)
      return Redacted.make(code)
    })

    const createSignInCodeForTheNextProcess = Effect.map(createRandomSecret, Redacted.make)

    const useUpCode = (code: string, now: number) =>
      Ref.modify(expiryTimeByCode, (codes) => {
        const expiresAt = codes.get(code)
        const remaining = new Map(codes)
        remaining.delete(code)
        return [expiresAt !== undefined && expiresAt > now, remaining] as const
      })

    const exchangeCodeForSessionToken = (code: Redacted.Redacted<string>) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const codeWasValid = yield* useUpCode(Redacted.value(code), now)
        if (!codeWasValid) return yield* new SignInCodeNotValid()
        const token = yield* createRandomSecret
        yield* Ref.update(sessionTokens, (tokens) => new Set(tokens).add(token))
        return Redacted.make(token)
      })

    const isSessionTokenValid = (token: Redacted.Redacted<string>) =>
      Effect.map(Ref.get(sessionTokens), (tokens) => {
        let found = false
        for (const known of tokens)
          found = areEqualInConstantTime(known, Redacted.value(token)) || found
        return found
      })

    return {
      createSignInCode,
      createSignInCodeForTheNextProcess,
      exchangeCodeForSessionToken,
      isSessionTokenValid,
    }
  }),
)
