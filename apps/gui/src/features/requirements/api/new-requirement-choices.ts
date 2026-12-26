import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import { defaultAgentDisplayName } from "../utils/default-agent.ts"

/** What the Home chat box offers: the projects a requirement can go to, and the chat's agent. */
export interface NewRequirementChoices {
  readonly projects: ReadonlyArray<typeof ProjectSummary.Type>
  /** The default agent, which the chat uses. `undefined`: no agent yet. */
  readonly agentName: string | undefined
}

const loadNewRequirementChoices = (daemon: DaemonClient) =>
  Effect.all(
    { projects: daemon["project.list"](), agents: daemon["agent.list"]() },
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(
      ({ projects, agents }): NewRequirementChoices => ({
        projects: projects.filter((project) => project.status === "ok"),
        agentName: defaultAgentDisplayName(agents),
      }),
    ),
  )

/** The projects and the agent for the Home chat box. Read it under `Loading`. */
export function createNewRequirementChoices(): Accessor<NewRequirementChoices> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadNewRequirementChoices(daemon))
  })
}
