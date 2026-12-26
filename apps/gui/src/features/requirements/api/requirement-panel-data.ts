import type {
  ProjectId,
  RequirementDetail,
  RequirementId,
  RequirementMessage,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import { defaultAgentDisplayName, defaultAgentSignInCommand } from "../utils/default-agent.ts"

/** What the requirement panel shows: the requirement, its chat, its project and the agent. */
export interface RequirementPanelData {
  readonly project: typeof ProjectSummary.Type | undefined
  readonly detail: RequirementDetail
  readonly messages: ReadonlyArray<RequirementMessage>
  /** The default agent, which the chat uses. `undefined`: no agent yet. */
  readonly agentName: string | undefined
  readonly agentSignInCommand: string | undefined
}

const loadRequirementPanelData = (daemon: DaemonClient, project: ProjectId, id: RequirementId) =>
  Effect.all(
    {
      projects: daemon["project.list"](),
      detail: daemon["requirement.get"]({ project, requirement: id }),
      messages: daemon["requirement.messages"]({ project, requirement: id }),
      agents: daemon["agent.list"](),
    },
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(
      ({ projects, detail, messages, agents }): RequirementPanelData => ({
        project: projects.find((candidate) => candidate.id === project),
        detail,
        messages,
        agentName: defaultAgentDisplayName(agents),
        agentSignInCommand: defaultAgentSignInCommand(agents),
      }),
    ),
  )

/**
 * One requirement with its chat, from the daemon. It loads again after each change the daemon
 * reports, so a saved chat turn shows up. Read it under `Loading`.
 */
export function createRequirementPanelData(
  project: ProjectId,
  id: RequirementId,
): Accessor<RequirementPanelData> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadRequirementPanelData(daemon, project, id))
  })
}
