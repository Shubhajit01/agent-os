import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { Effect, type Exit } from "effect"
import { isOnlyForTheRunButton } from "./daemon-changes.ts"
import type { DaemonClient } from "./daemon-client.ts"

/**
 * Decision: only reads whose every change comes with a `daemon.watch` event. A read of something
 * that can change in silence (agents, settings, commands) is asked each time.
 */
const SHARED_READS: ReadonlySet<PropertyKey> = new Set([
  "project.list",
  "project.history",
  "requirement.list",
  "requirement.get",
  "requirement.messages",
  "requirement.planningProgress",
  "discussion.list",
  "task.list",
  "scheduler.status",
  "permission.overview",
  "spending.ofProject",
])

/** The reads that `SpendingChanged` changes. It comes all the time while an agent works. */
const READS_OF_AMOUNTS: ReadonlySet<PropertyKey> = new Set(["spending.ofProject"])

/** So that a lost event, or a deleted project folder (no event), shows with the next change. */
const ANSWER_IS_SHARED_FOR_MILLIS = 30_000

interface SharedRead {
  readonly rpc: PropertyKey
  /** `undefined` for a read about all projects, such as the project list. */
  readonly project: ProjectId | undefined
  readonly askedAt: number
  readonly answer: Promise<Exit.Exit<unknown, unknown>>
}

export interface SharedReads {
  /** The daemon client, but it asks a shared read only when no one else did it for this state. */
  readonly daemon: DaemonClient
  /** The reads of the event's project, and those about all projects, are old now. */
  readonly forgetWhatTheEventChanged: (event: DaemonEvent) => void
  readonly forgetAll: () => void
}

export function createSharedReads(daemon: DaemonClient, now: () => number = Date.now): SharedReads {
  const reads = new Map<string, SharedRead>()

  const ask = (
    key: string,
    rpc: PropertyKey,
    project: ProjectId | undefined,
    call: Effect.Effect<unknown, unknown>,
  ): SharedRead => {
    const read = { rpc, project, askedAt: now(), answer: Effect.runPromiseExit(call) }
    reads.set(key, read)
    read.answer.then((exit) => {
      if (exit._tag === "Failure" && reads.get(key) === read) reads.delete(key)
    })
    return read
  }

  const sharedAnswer = (
    key: string,
    rpc: PropertyKey,
    project: ProjectId | undefined,
    call: Effect.Effect<unknown, unknown>,
  ) =>
    Effect.suspend(() => {
      const shared = reads.get(key)
      const read =
        shared !== undefined && now() - shared.askedAt < ANSWER_IS_SHARED_FOR_MILLIS
          ? shared
          : ask(key, rpc, project, call)
      return Effect.flatten(Effect.promise(() => read.answer))
    })

  return {
    daemon: new Proxy(daemon, {
      get: (client, rpc) => {
        const callDaemon = Reflect.get(client, rpc) as (payload?: {
          readonly project?: ProjectId
        }) => Effect.Effect<unknown, unknown>
        if (!SHARED_READS.has(rpc)) return callDaemon
        return (payload?: { readonly project?: ProjectId }) =>
          sharedAnswer(
            `${String(rpc)} ${JSON.stringify(payload)}`,
            rpc,
            payload?.project,
            callDaemon(payload),
          )
      },
    }),
    forgetWhatTheEventChanged: (event) => {
      if (isOnlyForTheRunButton(event)) return
      const onlyAmountsChanged = event._tag === "SpendingChanged"
      for (const [key, { rpc, project }] of reads) {
        const isAboutIt = project === undefined || project === event.project
        if (isAboutIt && (!onlyAmountsChanged || READS_OF_AMOUNTS.has(rpc))) reads.delete(key)
      }
    },
    forgetAll: () => reads.clear(),
  }
}
