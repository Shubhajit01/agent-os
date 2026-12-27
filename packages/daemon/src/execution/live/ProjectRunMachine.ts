import type { PauseReason } from "@agent-os/domain"
import { assign, fromPromise, setup, stateIn } from "xstate"

/** What the forge said in the last check of the PRs. */
export type ForgeCheck =
  | { readonly _tag: "Checked" }
  /** The forge did not answer: the next check tries again. */
  | { readonly _tag: "Unreachable"; readonly reason: string }
  /** No forge connection or token: the project pauses with the reason (R12). */
  | { readonly _tag: "AccessLost"; readonly reason: PauseReason }

/** What one round of `checkPullRequestsThenStartReadyTasks` gives back to the machine. */
export interface RoundResult {
  readonly forge: ForgeCheck
  /** `review.pollSeconds` at this round: the wait before the next round. */
  readonly secondsToNextRound: number
}

export interface ProjectRunContext {
  readonly secondsToNextRound: number
  /** The reason of the last forge problem, or `undefined` when the last check worked. */
  readonly forgeUnreachableReason: string | undefined
  /** Why the project is paused: the user, or an error such as `AgentAuthRequired`. */
  readonly pauseReason: PauseReason | undefined
}

export type ProjectRunEvent =
  /** A task changed (for example `req plan` stored tasks, or an attempt ended): start a round. */
  | { readonly type: "Wake" }
  /** The user pauses: no new round, and the attempts of the project stop. */
  | { readonly type: "Pause" }
  /** An attempt hit an error of the device: no new round; agents that already work run on. */
  | { readonly type: "DeviceProblem"; readonly reason: PauseReason }
  /** The user continues after a pause, or tries again during a `UsageLimitWait`. */
  | { readonly type: "Resume" }

/**
 * The scheduler of one project, as one XState machine (docs/execution.md).
 *
 * - `CheckingPullRequestsAndStartingReadyTasks`: one round runs. It checks the PRs of the
 *   project (open, merge, send back), then starts attempts for ready tasks up to
 *   `execution.parallel`. A wake during the round is kept in the child state `WokenDuringRound`,
 *   so one more round runs right after.
 * - `WaitingForWork`: waits for a wake, or `review.pollSeconds` with no wake.
 * - `Paused`: no round runs and no agent starts until `Resume`. A claimed task whose agent has not
 *   started goes back to `planned`.
 *
 * The round and the stops of attempts are Effect code from `SchedulerLive`, which gives them with
 * `machine.provide`. Each attempt runs in the background, outside the machine, and sends `Wake`
 * when it ends (or `DeviceProblem` first, for an error of the device).
 */
export const projectRunMachine = setup({
  types: {
    context: {} as ProjectRunContext,
    events: {} as ProjectRunEvent,
    input: {} as { readonly secondsToNextRound: number },
  },
  actors: {
    checkPullRequestsThenStartReadyTasks: fromPromise<RoundResult>(() =>
      Promise.reject(new Error("given by SchedulerLive")),
    ),
  },
  actions: {
    stopAttemptsOfProject: () => {},
    stopAttemptsWhoseAgentHasNotStarted: () => {},
    rememberPauseReason: assign({
      pauseReason: (_, params: { readonly reason: PauseReason }) => params.reason,
    }),
    rememberRoundResult: assign((_, result: RoundResult) => ({
      secondsToNextRound: result.secondsToNextRound,
      forgeUnreachableReason: result.forge._tag === "Unreachable" ? result.forge.reason : undefined,
    })),
  },
  guards: {
    forgeAccessLost: (_, result: RoundResult) => result.forge._tag === "AccessLost",
  },
  delays: {
    timeToNextRound: ({ context }) => context.secondsToNextRound * 1000,
  },
}).createMachine({
  id: "projectRun",
  context: ({ input }) => ({
    secondsToNextRound: input.secondsToNextRound,
    forgeUnreachableReason: undefined,
    pauseReason: undefined,
  }),
  initial: "CheckingPullRequestsAndStartingReadyTasks",
  states: {
    CheckingPullRequestsAndStartingReadyTasks: {
      initial: "NoWakeDuringRound",
      states: {
        NoWakeDuringRound: { on: { Wake: "WokenDuringRound", Resume: "WokenDuringRound" } },
        WokenDuringRound: {},
      },
      invoke: {
        src: "checkPullRequestsThenStartReadyTasks",
        onDone: [
          {
            guard: { type: "forgeAccessLost", params: ({ event }) => event.output },
            target: "Paused",
            actions: {
              type: "rememberPauseReason",
              params: ({ event }) => ({
                reason:
                  event.output.forge._tag === "AccessLost"
                    ? event.output.forge.reason
                    : { _tag: "PausedByError", errorCode: "", message: "" },
              }),
            },
          },
          {
            guard: stateIn({ CheckingPullRequestsAndStartingReadyTasks: "WokenDuringRound" }),
            target: "CheckingPullRequestsAndStartingReadyTasks",
            reenter: true,
            actions: { type: "rememberRoundResult", params: ({ event }) => event.output },
          },
          {
            target: "WaitingForWork",
            actions: { type: "rememberRoundResult", params: ({ event }) => event.output },
          },
        ],
        onError: { target: "WaitingForWork" },
      },
    },
    WaitingForWork: {
      on: {
        Wake: "CheckingPullRequestsAndStartingReadyTasks",
        Resume: "CheckingPullRequestsAndStartingReadyTasks",
      },
      after: { timeToNextRound: "CheckingPullRequestsAndStartingReadyTasks" },
    },
    Paused: {
      entry: "stopAttemptsWhoseAgentHasNotStarted",
      on: { Resume: "CheckingPullRequestsAndStartingReadyTasks" },
    },
  },
  on: {
    Pause: {
      target: ".Paused",
      actions: [
        { type: "rememberPauseReason", params: { reason: { _tag: "PausedByUser" } } },
        "stopAttemptsOfProject",
      ],
    },
    DeviceProblem: {
      target: ".Paused",
      actions: { type: "rememberPauseReason", params: ({ event }) => ({ reason: event.reason }) },
    },
  },
})
