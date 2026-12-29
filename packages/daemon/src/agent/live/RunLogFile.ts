import type { AgentUpdate, ProjectId, TaskId } from "@agent-os/domain"
import {
  DateTime,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  PubSub,
  Result,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import { DeviceGuard, Home } from "../../device/index.ts"
import { RunLog, RunLogEntry } from "../RunLog.ts"

/** The folder of the run logs, under the home folder. */
export const RUNS_DIR = "runs"

const LineJson = Schema.fromJsonString(RunLogEntry)
const encodeLine = Schema.encodeEffect(LineJson)
const decodeLine = Schema.decodeEffect(LineJson)

/** A line number in the file, or the end of the attempt. */
type Live = { readonly n: number; readonly entry: RunLogEntry } | { readonly end: true }

/** One attempt that this daemon writes now. */
interface Attempt {
  readonly lock: Semaphore.Semaphore
  readonly pubsub: PubSub.PubSub<Live>
  /** Lines in the file. */
  count: number
  done: boolean
}

/**
 * `RunLog` as JSONL files: `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`, one
 * `RunLogEntry` per line. Folders 0700, files 0600: a log holds the agent's output about the
 * user's code. Every write passes `DeviceGuard.allowWrite`.
 *
 * - `write` appends one line under a lock per attempt, then tells live followers its line number.
 *   A failed write is logged, not raised: a lost log line never stops an attempt.
 * - `follow` subscribes first, reads the file, then takes live lines after the last line read,
 *   so no line is lost or seen twice. It ends at `finish`, or at once for an attempt that this
 *   daemon does not write now (an ended attempt, or one from before a restart).
 * - A torn last line (a crash in a write) is skipped.
 */
export const RunLogFile = Layer.effect(
  RunLog,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const guard = yield* DeviceGuard
    const root = path.join((yield* Home).root, RUNS_DIR)
    const attempts = new Map<string, Attempt>()

    const taskDir = (project: ProjectId, task: TaskId) => path.join(root, project, task)
    const fileOf = (project: ProjectId, task: TaskId, attempt: number) =>
      path.join(taskDir(project, task), `${attempt}.jsonl`)

    const readLines = (file: string) =>
      fs.readFileString(file).pipe(
        Effect.map((text) => text.split("\n").filter((l) => l !== "")),
        Effect.catchTag("PlatformError", (e) =>
          e.reason._tag === "NotFound" ? Effect.succeed([]) : Effect.fail(e),
        ),
      )

    /** The state of an attempt this daemon writes; made at its first write. */
    const live = (project: ProjectId, task: TaskId, attempt: number) =>
      Effect.gen(function* () {
        const file = fileOf(project, task, attempt)
        const known = attempts.get(file)
        if (known !== undefined) return known
        const made: Attempt = {
          lock: yield* Semaphore.make(1),
          pubsub: yield* PubSub.unbounded<Live>(),
          count: (yield* Effect.orElseSucceed(readLines(file), () => [])).length,
          done: false,
        }
        // Another fiber may have made it while this one read the file.
        const again = attempts.get(file)
        if (again !== undefined) return again
        attempts.set(file, made)
        return made
      })

    const append = (file: string, line: string) =>
      Effect.gen(function* () {
        yield* guard.allowWrite(file)
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        yield* fs.makeDirectory(path.dirname(file), { recursive: true, mode: 0o700 })
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        yield* fs.writeFileString(file, `${line}\n`, { flag: "a", mode: 0o600 })
      })

    const decodeAll = (lines: ReadonlyArray<string>) =>
      Effect.map(
        Effect.forEach(lines, (l) => Effect.option(decodeLine(l))),
        (all) => all.flatMap((o) => (Option.isSome(o) ? [o.value] : [])),
      )

    return RunLog.of({
      write: (project, task, attempt, update: AgentUpdate) =>
        Effect.gen(function* () {
          const state = yield* live(project, task, attempt)
          const entry: RunLogEntry = { at: yield* DateTime.now, update }
          const line = yield* encodeLine(entry)
          yield* state.lock.withPermits(1)(
            Effect.gen(function* () {
              yield* append(fileOf(project, task, attempt), line)
              state.count += 1
              yield* PubSub.publish(state.pubsub, { n: state.count, entry })
            }),
          )
        }).pipe(Effect.catch((e) => Effect.logWarning("run log: a line was not written", e))),

      finish: (project, task, attempt) =>
        Effect.gen(function* () {
          const state = attempts.get(fileOf(project, task, attempt))
          if (state === undefined) return
          yield* state.lock.withPermits(1)(
            Effect.gen(function* () {
              state.done = true
              yield* PubSub.publish(state.pubsub, { end: true })
            }),
          )
          attempts.delete(fileOf(project, task, attempt))
        }),

      follow: (project, task, attempt) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const file = fileOf(project, task, attempt)
            const state = attempts.get(file)
            if (state === undefined || state.done) {
              const lines = yield* Effect.orElseSucceed(readLines(file), () => [])
              return Stream.fromIterable(yield* decodeAll(lines))
            }
            // Subscribe and read under the write lock: no line between the two.
            const [sub, lines] = yield* state.lock.withPermits(1)(
              Effect.all([PubSub.subscribe(state.pubsub), readLines(file)]),
            )
            const past = yield* decodeAll(lines)
            const read = lines.length
            const rest = Stream.fromSubscription(sub).pipe(
              Stream.takeWhile((m) => !("end" in m)),
              Stream.filterMap((m) =>
                "end" in m || m.n <= read ? Result.fail(m) : Result.succeed(m.entry),
              ),
            )
            return Stream.concat(Stream.fromIterable(past), rest)
          }).pipe(Effect.orElseSucceed(() => Stream.empty)),
        ),

      linesSoFar: (project, task, attempt) =>
        Effect.orElseSucceed(readLines(fileOf(project, task, attempt)), () => []).pipe(
          Effect.flatMap(decodeAll),
        ),

      attempts: (project, task) =>
        fs.readDirectory(taskDir(project, task)).pipe(
          Effect.map((names) =>
            names
              .flatMap((n) => {
                const m = /^(\d+)\.jsonl$/.exec(n)
                return m?.[1] === undefined ? [] : [Number(m[1])]
              })
              .sort((a, b) => a - b),
          ),
          Effect.orElseSucceed(() => []),
        ),

      prune: (maxAge) =>
        Effect.gen(function* () {
          const cutoff = DateTime.toEpochMillis(yield* DateTime.now) - Duration.toMillis(maxAge)
          let removed = 0
          const list = (dir: string) =>
            Effect.orElseSucceed(fs.readDirectory(dir), () => [] as ReadonlyArray<string>)
          for (const project of yield* list(root)) {
            for (const task of yield* list(path.join(root, project))) {
              const dir = path.join(root, project, task)
              for (const name of yield* list(dir)) {
                const file = path.join(dir, name)
                if (attempts.has(file) || !name.endsWith(".jsonl")) continue
                const info = yield* Effect.option(fs.stat(file))
                const mtime = Option.flatMap(info, (i) => i.mtime)
                if (Option.isNone(mtime) || mtime.value.getTime() >= cutoff) continue
                yield* guard.allowWrite(file)
                // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
                yield* fs.remove(file)
                removed += 1
              }
              if ((yield* list(dir)).length === 0) {
                yield* guard.allowWrite(dir)
                // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
                yield* fs.remove(dir)
              }
            }
          }
          return removed
        }).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("run log: prune stopped", e), 0))),
    })
  }),
)
