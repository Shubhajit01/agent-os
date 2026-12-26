import { type Duration, Effect, Stream } from "effect"

const MOST_LINES_AT_ONCE = 5000

/**
 * Follows the log of one attempt until the attempt ends. `task.logs` ends at once while the
 * attempt has no log file yet (the agent writes its first line a moment after the claim), so
 * while `attemptIsRunning()` holds, it asks again after `retryAfter`. `task.logs` sends the past
 * lines again on each try, so the lines on screen stay until the first new ones replace them. Lines
 * that come at almost the same time show together.
 */
export const followAttemptLog = <Line, E>(options: {
  readonly openLog: () => Stream.Stream<Line, E>
  readonly attemptIsRunning: () => boolean
  readonly showLines: (lines: ReadonlyArray<Line>) => void
  readonly retryAfter: Duration.Input
}): Effect.Effect<void, E> => {
  const followOnce = Effect.suspend(() => {
    let linesSoFar: ReadonlyArray<Line> = []
    return options.openLog().pipe(
      Stream.groupedWithin(MOST_LINES_AT_ONCE, "100 millis"),
      Stream.runForEach((newLines) =>
        Effect.sync(() => {
          linesSoFar = [...linesSoFar, ...newLines]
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
