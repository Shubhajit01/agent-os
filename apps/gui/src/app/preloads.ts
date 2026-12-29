import type { AgentName, ProjectId, RequirementId } from "@agent-os/domain"
import { type RoutePreloadFunc, useLocation } from "@solidjs/router"
import { createEffect, createMemo, onSettled } from "solid-js"
import { activityFeedQuestion } from "@/features/activity/api/activity-feed.ts"
import { ENTRIES_EACH_STEP } from "@/features/activity/stores/entries-per-project-limit.ts"
import { projectChatQuestion } from "@/features/chat/api/project-chat.ts"
import { projectPermissionsQuestion } from "@/features/permissions/api/permission-overviews.ts"
import { requirementOverviewQuestion } from "@/features/requirements/api/requirement-overview.ts"
import { requirementPanelQuestion } from "@/features/requirements/api/requirement-panel-data.ts"
import { projectCommandsQuestion } from "@/features/settings/api/project-commands.ts"
import { projectOfSettingsQuestion } from "@/features/settings/api/project-of-settings.ts"
import { settingsOverviewQuestion } from "@/features/settings/api/settings-overview.ts"
import { requirementTaskGraphQuestion } from "@/features/tasks/api/requirement-task-graph.ts"
import { taskOverviewQuestion } from "@/features/tasks/api/task-overview.ts"
import { loadGraphLayoutCode } from "@/features/tasks/utils/task-graph-layout.ts"
import { agentPlanLimitsQuestion } from "@/features/usage/api/agent-plan-limits.ts"
import { spendingOverviewQuestion } from "@/features/usage/api/spending-overview.ts"
import { PERIOD_AT_FIRST } from "@/features/usage/stores/spending-choices.ts"
import { agentListQuestion } from "@/lib/agent-list.ts"
import { agentModelOfferQuestion } from "@/lib/agent-model-offer.ts"
import { type DaemonQuestion, type KeptAnswers, useKeptAnswers } from "@/lib/kept-answers.ts"
import { projectOfPath } from "@/lib/screen-paths.ts"

interface AddressParams {
  readonly project?: string
  readonly requirement?: string
}

/**
 * Asks what a page shows while the pointer or the focus is on a link to it. The open page asks for
 * itself, so a page change asks nothing here.
 */
const preloadOnLinkIntent =
  (questionsOf: (params: AddressParams) => ReadonlyArray<DaemonQuestion<unknown>>) =>
  ({ params, intent }: Parameters<RoutePreloadFunc>[0]): void => {
    if (intent !== "preload") return
    const keptAnswers = useKeptAnswers()
    for (const question of questionsOf(params)) keptAnswers.preload(question)
  }

const projectIn = (params: AddressParams) => params.project as ProjectId
const requirementIn = (params: AddressParams) => params.requirement as RequirementId

const preloadProjectHome = preloadOnLinkIntent((params) => [
  projectChatQuestion(projectIn(params)),
  requirementOverviewQuestion(projectIn(params)),
  projectPermissionsQuestion,
  agentListQuestion,
])

const preloadRequirements = preloadOnLinkIntent((params) => [
  requirementOverviewQuestion(projectIn(params)),
])

const preloadRequirementPanel = preloadOnLinkIntent((params) => [
  requirementPanelQuestion(projectIn(params), requirementIn(params)),
])

export const preloadHomeOrPanel = (address: Parameters<RoutePreloadFunc>[0]): void =>
  address.params.requirement === undefined
    ? preloadProjectHome(address)
    : preloadRequirementPanel(address)

export const preloadRequirementsOrPanel = (address: Parameters<RoutePreloadFunc>[0]): void =>
  address.params.requirement === undefined
    ? preloadRequirements(address)
    : preloadRequirementPanel(address)

export const preloadTasks = preloadOnLinkIntent(() => [taskOverviewQuestion])

export const preloadTaskGraph = preloadOnLinkIntent((params) => [
  requirementTaskGraphQuestion(projectIn(params), requirementIn(params)),
])

export const preloadActivity = preloadOnLinkIntent(() => [activityFeedQuestion(ENTRIES_EACH_STEP)])

export const preloadPermissions = preloadOnLinkIntent(() => [projectPermissionsQuestion])

export const preloadProjectSettings = preloadOnLinkIntent((params) => [
  projectOfSettingsQuestion(projectIn(params)),
  projectCommandsQuestion(projectIn(params)),
])

export const preloadSettings = preloadOnLinkIntent(() => [settingsOverviewQuestion])

const preloadForEachAgent = async (
  keptAnswers: KeptAnswers,
  questionOf: (name: AgentName) => DaemonQuestion<unknown>,
) => {
  const { answer: agents } = await keptAnswers.askUnlessNew(agentListQuestion)
  for (const { name } of agents) {
    void keptAnswers.keepSavedAnswer(questionOf(name))
    keptAnswers.preload(questionOf(name))
  }
}

export const preloadUsage = ({ intent }: Parameters<RoutePreloadFunc>[0]): void => {
  if (intent !== "preload") return
  const keptAnswers = useKeptAnswers()
  keptAnswers.preload(spendingOverviewQuestion(PERIOD_AT_FIRST))
  void preloadForEachAgent(keptAnswers, agentPlanLimitsQuestion).catch(() => undefined)
}

const questionsOfEveryTab = (project: ProjectId): ReadonlyArray<DaemonQuestion<unknown>> => [
  projectChatQuestion(project),
  requirementOverviewQuestion(project),
  agentListQuestion,
  taskOverviewQuestion,
  activityFeedQuestion(ENTRIES_EACH_STEP),
  projectPermissionsQuestion,
  projectOfSettingsQuestion(project),
  projectCommandsQuestion(project),
]

const QUESTIONS_OF_PAGES_FOR_ALL_PROJECTS = [
  settingsOverviewQuestion,
  spendingOverviewQuestion(PERIOD_AT_FIRST),
]

/**
 * Keeps the answers for every tab of the open project, Usage and Settings ready, so that each of
 * them opens with its data.
 */
export function createPagesReadyBeforeThePress() {
  const keptAnswers = useKeptAnswers()
  const location = useLocation()
  const openProject = createMemo(() => projectOfPath(location.pathname))
  createEffect(openProject, (project) => {
    const ofTheTabs = project === undefined ? [] : questionsOfEveryTab(project)
    keptAnswers.keepReady([...ofTheTabs, ...QUESTIONS_OF_PAGES_FOR_ALL_PROJECTS], ofTheTabs)
  })
}

/**
 * What seldom changes, asked once when the app opens: the models of each agent, which take a few
 * seconds.
 */
export function createAgentModelPreloadAtTheStart() {
  const keptAnswers = useKeptAnswers()
  onSettled(() => {
    void preloadForEachAgent(keptAnswers, agentModelOfferQuestion).catch(() => undefined)
  })
}

/** Loads the layout code of the task graph when the browser has nothing else to do. */
export function createGraphCodePreloadWhenIdle() {
  onSettled(() => {
    // A failure says nothing: the graph loads the code again.
    const load = () => void loadGraphLayoutCode().catch(() => undefined)
    // Safari has no `requestIdleCallback`.
    if (window.requestIdleCallback === undefined) window.setTimeout(load, 2_000)
    else window.requestIdleCallback(load)
  })
}
