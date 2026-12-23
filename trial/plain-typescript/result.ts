/**
 * An answer that is either a value or an expected error. Plain TypeScript has no typed
 * `throw`, so a function that can fail in a known way returns a `Result`, and the caller
 * must check `ok` before it can use the value.
 */
export type Result<Value, Failure> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly error: Failure }

export const success = <Value>(value: Value): Result<Value, never> => ({ ok: true, value })

export const failure = <Failure>(error: Failure): Result<never, Failure> => ({ ok: false, error })
