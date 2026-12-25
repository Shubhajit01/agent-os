import { type Duration, Effect, Stream } from "effect"

/**
 * Follows the log of one attempt until the attempt ends. `task.logs` ends at once while the
 * attempt has no log file yet (the agent writes its first line a moment after the claim), so
 * while `attemptIsRunning()` holds, it asks again after `retryAfter`. Each try starts with an
 * empty list: `task.logs` sends the past lines again.
 */
export const followAttemptLog = <Line, E>(options: {
  readonly openLog: () => Stream.Stream<Line, E>
  readonly attemptIsRunning: () => boolean
  readonly showLines: (lines: ReadonlyArray<Line>) => void
  readonly retryAfter: Duration.Input
}): Effect.Effect<void, E> => {
  const followOnce = Effect.suspend(() => {
    let linesSoFar: ReadonlyArray<Line> = []
    options.showLines(linesSoFar)
    return options.openLog().pipe(
      Stream.runForEach((line) =>
        Effect.sync(() => {
          linesSoFar = [...linesSoFar, line]
          options.showLines(linesSoFar)
        }),
      ),
    )
  })
  const followUntilAttemptEnds: Effect.Effect<void, E> = followOnce.pipe(
    Effect.andThen(
      Effect.suspend(() =>
        options.attemptIsRunning()
          ? Effect.sleep(options.retryAfter).pipe(Effect.andThen(followUntilAttemptEnds))
          : Effect.void,
      ),
    ),
  )
  return followUntilAttemptEnds
}
