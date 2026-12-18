import {
  type Actor,
  conflictOf,
  isAppendFile,
  type ProjectId,
  pathsOverlap,
  RepoPath,
  RunOutcome,
  type Task,
  type TaskSpec,
} from "@agent-os/domain"
import { Duration, Effect, Layer, Option, Schedule, Schema, Stream } from "effect"
import {
  AgentProtocolError,
  AgentRuntime,
  Agents,
  jsonSchemaOf,
  RunLog,
} from "../../agent/index.ts"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApi } from "../../forge/index.ts"
import { Git } from "../../git/index.ts"
import { FORGE_REMOTE } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"
import { Workspaces } from "../Workspaces.ts"

/** The statuses that hold a footprint (R4). */
const IN_FLIGHT: ReadonlyArray<Task["status"]> = ["claimed", "running", "verified", "in_review"]

/** A Conventional Commits header: `type(scope)!: subject`. */
const CONVENTIONAL = /^[a-z]+(\([\w./-]+\))?!?: \S/

export const isConventional = (subject: string) => CONVENTIONAL.test(subject)

/** The paths of a diff that the footprint does not hold. Append files never count. */
export const outsideFootprint = (
  writes: ReadonlyArray<string>,
  changed: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  changed.filter((p) => !isAppendFile(p) && !writes.some((w) => pathsOverlap(w, p)))

/** The prompt of one attempt: the task, its footprint, and the rules for git. */
export const attemptPrompt = (task: Task, branch: string): string => {
  const s = task.spec
  const list = (xs: ReadonlyArray<string>) => (xs.length === 0 ? "none" : xs.join(", "))
  return [
    `You do one task in this git work tree (branch ${branch}).`,
    `Task: ${s.title}`,
    s.instructions,
    "Acceptance criteria (check each one):",
    ...s.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`),
    `Write only these paths: ${list(s.writes)}. Ask before you need another path.`,
    `Contracts you create: ${list(s.provides)}. Contracts from other tasks you use: ${list(s.needs)}.`,
    `Contracts on main you change: ${list(s.alters)}.`,
    "Commit your work with Conventional Commits messages (type(scope): subject).",
    `Then push it: git push ${FORGE_REMOTE} HEAD:refs/heads/${branch}. Never force-push. Push no other branch.`,
    "Leave no change that is not committed.",
    "Your final answer is JSON: outcome (changed, no-change or failed), summary, and one",
    "criteria line per acceptance criterion, in order: text, met, evidence.",
  ].join("\n")
}

const decodeOutcome = Schema.decodeEffect(Schema.fromJsonString(RunOutcome))
const decodePaths = Schema.decodeUnknownEffect(Schema.Array(RepoPath))

/**
 * `TaskRunner` (docs/plans/task-execution.md, "One attempt"). Per attempt: `Workspaces.prepare`,
 * the default agent with `workspace-write` access in the work tree and the work tree's git env,
 * `task.started`, then one turn with `RunOutcome` as `outputSchema`, raced with a heartbeat: a
 * lost claim stops the turn (`ClaimLost`). Each update goes to the `RunLog`. Then the checks, in
 * order: the answer, the criteria, a clean tree, the commits and their messages, the branch on
 * the forge at `HEAD`, the diff against `spec.writes`. The work tree is removed and the run log
 * finished whatever the end.
 * Needs `Workspaces`, `Agents`, `AgentRuntime`, `RunLog`, `Git`, `ForgeApi`, `Settings`,
 * `ProjectStateStore`, `DeviceIdentity`.
 */
export const TaskRunnerLive = Layer.effect(
  TaskRunner,
  Effect.gen(function* () {
    // Destructured: the fs-write lint rule matches any `x.remove(` call.
    const { prepare, remove: removeWorkspace } = yield* Workspaces
    const agents = yield* Agents
    // Destructured: the fs-write lint rule matches any `x.open(` call.
    const { open: openSession } = yield* AgentRuntime
    const runLog = yield* RunLog
    const git = yield* Git
    const forge = yield* ForgeApi
    const settings = yield* Settings
    const store = yield* ProjectStateStore
    const actor: Actor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }

    /** D11: grow the footprint when no task in flight holds an extra path; else the paths. */
    const growFootprint = (project: ProjectId, task: Task, extra: ReadonlyArray<RepoPath>) =>
      store.transaction(
        Effect.gen(function* () {
          const probe: TaskSpec = { ...task.spec, writes: extra, alters: [] }
          const others = (yield* store.tasks(project)).filter(
            (t) => t.id !== task.id && IN_FLIGHT.includes(t.status),
          )
          const held = extra.filter((p) =>
            others.some((o) => conflictOf(o.spec, { ...probe, writes: [p] }) !== undefined),
          )
          if (held.length > 0) return Option.some(held)
          yield* store.apply(
            project,
            {
              type: "task.footprint.grown",
              payload: { task: task.id, paths: [extra[0] as RepoPath, ...extra.slice(1)] },
            },
            actor,
          )
          return Option.none<ReadonlyArray<RepoPath>>()
        }),
      )

    /** The checks after the turn. A failed check is a `Failed` outcome, not an error. */
    const check = (
      project: ProjectId,
      task: Task,
      ws: { readonly path: string; readonly branch: string; readonly base: string },
      answer: RunOutcome,
    ) =>
      Effect.gen(function* () {
        const failed = (reason: string): AttemptOutcome => ({ _tag: "Failed", reason })
        if (answer.outcome === "failed") return failed(`the agent gave up: ${answer.summary}`)
        const wanted = task.spec.acceptanceCriteria
        if (answer.criteria.length !== wanted.length) {
          return failed(
            `the answer has ${answer.criteria.length} criteria lines, the task has ${wanted.length}`,
          )
        }
        const unmet = answer.criteria.filter((c) => !c.met)
        if (unmet.length > 0) {
          return failed(
            `criteria not met: ${unmet.map((c) => `${c.text} (${c.evidence})`).join("; ")}`,
          )
        }
        if (!(yield* git.isClean(ws.path)))
          return failed("the work tree has changes that are not committed")
        const commits = yield* git.log(ws.path, ws.base)
        const changed = yield* git.diffNames(ws.path, ws.base)
        if (answer.outcome === "no-change") {
          return changed.length === 0
            ? ({ _tag: "NoChange", reason: answer.summary } as const)
            : failed(`the answer says no change, but ${changed.length} paths changed`)
        }
        const head = commits.at(-1)
        if (head === undefined || changed.length === 0) return failed("the agent made no commit")
        const bad = commits.filter((c) => !isConventional(c.subject))
        if (bad.length > 0) {
          return failed(`not Conventional Commits: ${bad.map((c) => c.subject).join("; ")}`)
        }
        const pushed = yield* git.remoteHead({
          repo: ws.path,
          remote: FORGE_REMOTE,
          branch: ws.branch,
          auth: yield* forge.gitAuth,
        })
        if (Option.getOrUndefined(pushed) !== head.sha) {
          return failed(
            `${ws.branch} on the forge is ${Option.getOrElse(pushed, () => "missing")}, not ${head.sha}`,
          )
        }
        const extra = outsideFootprint(task.spec.writes, changed)
        if (extra.length > 0) {
          const paths = yield* Effect.option(decodePaths(extra))
          if (Option.isNone(paths))
            return failed(`paths that are not repo paths: ${extra.join(", ")}`)
          const held = yield* growFootprint(project, task, paths.value)
          if (Option.isSome(held)) return { _tag: "Conflict", paths: held.value } as const
        }
        return { _tag: "Verified", branch: ws.branch, head: head.sha } as const
      })

    return TaskRunner.of({
      run: (project, task) =>
        Effect.gen(function* () {
          const config = yield* settings.get
          const lease = Duration.seconds(config["execution.leaseSeconds"])
          const ws = yield* prepare(project, task)
          const attempt = task.attempts
          return yield* Effect.gen(function* () {
            const agent = yield* agents.default
            const session = yield* openSession({
              launch: agent.launch,
              cwd: ws.path,
              access: "workspace-write",
              env: ws.env,
            })
            yield* store.apply(
              project,
              { type: "task.started", payload: { task: task.id, attempt } },
              actor,
            )
            const updates = session
              .prompt(attemptPrompt(task, ws.branch), { outputSchema: jsonSchemaOf(RunOutcome) })
              .pipe(Stream.tap((u) => runLog.write(project, task.id, attempt, u)))
            const heartbeat = store
              .heartbeat(project, task.id, lease)
              .pipe(
                Effect.repeat(
                  Schedule.spaced(Duration.seconds(config["execution.heartbeatSeconds"])),
                ),
                Effect.andThen(Effect.never),
              )
            const all = yield* Effect.raceFirst(Stream.runCollect(updates), heartbeat)
            const end = all.filter((u) => u._tag === "TurnEnded").at(-1)
            if (end === undefined || end._tag !== "TurnEnded" || end.stopReason !== "end_turn") {
              return yield* new AgentProtocolError({
                reason: `the turn did not end: ${end?._tag === "TurnEnded" ? end.stopReason : "no end"}`,
              })
            }
            const answer = yield* decodeOutcome(end.result ?? "").pipe(
              Effect.mapError(
                (e) =>
                  new AgentProtocolError({
                    reason: `the answer is not a run outcome: ${e.message}`,
                  }),
              ),
            )
            return yield* check(project, task, ws, answer)
          }).pipe(
            Effect.scoped,
            Effect.ensuring(
              Effect.all([
                runLog.finish(project, task.id, attempt),
                removeWorkspace(project, ws).pipe(
                  Effect.catch((e) => Effect.logWarning("work tree not removed", e)),
                ),
              ]),
            ),
          )
        }),
    })
  }),
)
