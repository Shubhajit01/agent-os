import {
  isSamePause,
  type ProjectId,
  type ProposalCard,
  ProposalCardId,
  type ProposalCardStatus,
  ProposedChange,
  ReplaceableRequirementStatus,
  type RequirementId,
  StructuredRequirement,
  taskCanBeRetried,
} from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { DateTime, Effect, Layer, Option, Schema, Semaphore } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { Scheduler } from "../../execution/index.ts"
import { IdGenerator } from "../../ids/index.ts"
import { Permissions } from "../../permission/index.ts"
import { ChangeManager, Planning } from "../../planning/index.ts"
import { AppRunCommands, AppRuns } from "../../project/index.ts"
import { RequirementRefinement, Requirements } from "../../requirement/index.ts"
import { Settings } from "../../settings/index.ts"
import { DaemonEvents, ProjectStateStore } from "../../state/index.ts"
import { ProposalCardNotFound, ProposalCardNotWaiting, ProposedChangeFailed } from "../Errors.ts"
import { ProjectChatStore } from "../ProjectChatStore.ts"
import { ProposalCards } from "../ProposalCards.ts"

const isSameChange = Schema.toEquivalence(ProposedChange)
const isSameForm = Schema.toEquivalence(StructuredRequirement)
const isReplaceable = Schema.is(ReplaceableRequirementStatus)

/**
 * `ProposalCards` on the use cases of the pages. A click first compares the card with the state.
 * A change in the state database and the new status of the card are one transaction, so the change
 * is made once also after a crash. The other changes (an answer to a request, a resume, a run) live
 * in the daemon's memory, and after a crash the comparison finds their card out of date.
 *
 * Needs `ProjectChatStore`, `Requirements`, `RequirementRefinement`, `ChangeManager`, `Planning`,
 * `ProjectStateStore`, `Settings`, `Permissions`, `Scheduler`, `AppRuns`, `AppRunCommands`,
 * `DeviceIdentity`, `IdGenerator` and `DaemonEvents`.
 */
export const ProposalCardsLive = Layer.effect(
  ProposalCards,
  Effect.gen(function* () {
    const store = yield* ProjectChatStore
    const requirements = yield* Requirements
    const refinement = yield* RequirementRefinement
    const changes = yield* ChangeManager
    const planning = yield* Planning
    const state = yield* ProjectStateStore
    const settings = yield* Settings
    const permissions = yield* Permissions
    const scheduler = yield* Scheduler
    const appRuns = yield* AppRuns
    const appRunCommands = yield* AppRunCommands
    const device = (yield* DeviceIdentity).deviceId
    const ids = yield* IdGenerator
    const events = yield* DaemonEvents
    const daemonScope = yield* Effect.scope

    /** Two clicks at once make the change once, and two tool calls at once make one card. */
    const oneCardAtATime = yield* Semaphore.make(1)

    const chatChanged = (project: ProjectId) =>
      events.publish({ _tag: "ProjectChatChanged", project })

    const requirementOf = (project: ProjectId, id: RequirementId) =>
      Effect.map(requirements.list(project), (all) =>
        all.find((requirement) => requirement.id === id),
      )

    /** Whether what the user sees on the card is still true. */
    const stillApplies = (project: ProjectId, change: ProposedChange) =>
      Effect.gen(function* () {
        switch (change._tag) {
          case "ChangeSetting":
            return String((yield* settings.get)[change.key]) === change.valueNow
          case "ChangeAutonomy":
            return (yield* permissions.autonomyOf(project)) === change.autonomyNow
          case "AnswerPermissionRequest":
            return (yield* permissions.overview(project)).waitingRequests.some(
              ({ id }) => id === change.request,
            )
          case "LockAndPlanRequirement": {
            const found = yield* requirementOf(project, change.requirement)
            return (
              found?.status === "draft" &&
              found.structured !== undefined &&
              isSameForm(found.structured, change.structured)
            )
          }
          case "ApprovePlan":
            return (
              (yield* requirementOf(project, change.requirement))?.status === "waiting_for_approval"
            )
          case "CancelRequirement":
            return isReplaceable((yield* requirementOf(project, change.requirement))?.status)
          case "DiscardDraft":
            return (yield* requirementOf(project, change.requirement))?.status === "draft"
          case "RetryTask": {
            const task = (yield* state.tasks(project)).find(({ id }) => id === change.task)
            if (task === undefined) return false
            const requirement = yield* requirementOf(project, task.requirementId)
            return requirement !== undefined && taskCanBeRetried(task, requirement)
          }
          case "ResumeWork": {
            const { reason } = yield* scheduler.status(project)
            return change.reason._tag === "PausedByUser"
              ? reason?._tag === "PausedByUser"
              : isSamePause(reason, change.reason)
          }
          case "RunApp": {
            if ((yield* appRuns.statusOf(project))._tag !== "NotRunning") return false
            const command = yield* appRunCommands.commandStateOf(project)
            if (command._tag === "Confirmed") return command.command === change.command
            return command._tag === "WaitingForUserToConfirm" && command.found === change.command
          }
        }
      })

    const withStatus = (card: ProposalCard, status: ProposalCardStatus) => {
      const answered: ProposalCard = { ...card, status }
      return Effect.as(store.saveCard(answered), answered)
    }

    const markChangeMade = (card: ProposalCard) =>
      Effect.flatMap(DateTime.now, (at) => withStatus(card, { _tag: "ChangeMade", at }))

    /** For a change in the state database: it and the card's status, together or not at all. */
    const changeAndMarkTogether = <A, E>(card: ProposalCard, change: Effect.Effect<A, E>) =>
      state.transaction(Effect.andThen(change, markChangeMade(card)))

    /** Planning asks an agent and takes minutes, so it goes on after the click was answered. */
    const planInTheBackground = (project: ProjectId, requirement: RequirementId) =>
      planning.planRequirement(project, requirement).pipe(
        Effect.andThen(scheduler.wake(project)),
        Effect.catchCause((cause) =>
          Effect.logWarning("The requirement of a card was not planned", cause),
        ),
        Effect.forkIn(daemonScope),
      )

    const makeChange = (project: ProjectId, card: ProposalCard) =>
      Effect.gen(function* () {
        const { change } = card
        switch (change._tag) {
          case "ChangeSetting":
            return yield* changeAndMarkTogether(card, settings.set(change.key, change.newValue))
          case "ChangeAutonomy":
            return yield* changeAndMarkTogether(
              card,
              permissions.setAutonomy(project, change.newAutonomy),
            )
          case "AnswerPermissionRequest":
            yield* permissions.answer(change.request, change.answer)
            return yield* markChangeMade(card)
          case "LockAndPlanRequirement": {
            const answered = yield* changeAndMarkTogether(
              card,
              refinement.lock(project, change.requirement),
            )
            yield* planInTheBackground(project, change.requirement)
            return answered
          }
          case "ApprovePlan": {
            const answered = yield* changeAndMarkTogether(
              card,
              planning.approvePlan(project, change.requirement),
            )
            yield* scheduler.wake(project)
            return answered
          }
          case "CancelRequirement":
            return yield* changeAndMarkTogether(card, changes.cancel(project, change.requirement))
          case "DiscardDraft":
            return yield* changeAndMarkTogether(
              card,
              refinement.discardDraft(project, change.requirement),
            )
          case "RetryTask": {
            const answered = yield* changeAndMarkTogether(
              card,
              state.applyChange(
                project,
                { type: "task.retried", payload: { task: change.task } },
                { kind: "daemon", id: device },
              ),
            )
            yield* scheduler.wake(project)
            return answered
          }
          case "ResumeWork":
            yield* scheduler.resume(project)
            return yield* markChangeMade(card)
          case "RunApp":
            yield* appRunCommands.confirm(project, change.command)
            yield* appRuns.start(project)
            return yield* markChangeMade(card)
        }
      })

    const failedChange = (card: ProposalCard, error: TaggedFailure) =>
      new ProposedChangeFailed({
        card: card.id,
        errorCode: error._tag,
        reason: describeError(error, "named"),
      })

    const waitingCard = (id: ProposalCardId) =>
      Effect.gen(function* () {
        const found = yield* store.findCard(id)
        if (Option.isNone(found)) return yield* new ProposalCardNotFound({ card: id })
        const { status } = found.value.card
        if (status._tag !== "WaitingForUser") {
          return yield* new ProposalCardNotWaiting({ card: id, status: status._tag })
        }
        return found.value
      })

    return ProposalCards.of({
      propose: (project, change) =>
        oneCardAtATime.withPermit(
          Effect.gen(function* () {
            const same = (yield* store.waitingCards(project)).find((card) =>
              isSameChange(card.change, change),
            )
            // "Try again" after a reply that made this card already.
            if (same !== undefined) return same
            const card: ProposalCard = {
              id: ProposalCardId.make(yield* ids.make("proposalCard")),
              change,
              status: { _tag: "WaitingForUser" },
            }
            yield* store.append(project, { _tag: "Proposal", card })
            yield* chatChanged(project)
            return card
          }),
        ),

      confirm: (id) =>
        oneCardAtATime.withPermit(
          Effect.gen(function* () {
            const { project, card } = yield* waitingCard(id)
            const answered = yield* Effect.gen(function* () {
              return (yield* stillApplies(project, card.change))
                ? yield* makeChange(project, card)
                : yield* withStatus(card, { _tag: "OutOfDate" })
            }).pipe(Effect.mapError((error) => failedChange(card, error)))
            yield* chatChanged(project)
            return answered
          }),
        ),

      decline: (id) =>
        oneCardAtATime.withPermit(
          Effect.gen(function* () {
            const { project, card } = yield* waitingCard(id)
            const at = yield* DateTime.now
            const answered = yield* withStatus(card, { _tag: "DeclinedByUser", at })
            yield* chatChanged(project)
            return answered
          }),
        ),
    })
  }),
)
