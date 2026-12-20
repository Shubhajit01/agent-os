import { AgentRpcs } from "./AgentRpcs.ts"
import { DaemonCoreRpcs } from "./DaemonCoreRpcs.ts"
import { ForgeRpcs } from "./ForgeRpcs.ts"
import { PlanningRpcs } from "./PlanningRpcs.ts"
import { ProjectRpcs } from "./ProjectRpcs.ts"
import { RequirementRefinementRpcs } from "./RequirementRefinementRpcs.ts"
import { RequirementRpcs } from "./RequirementRpcs.ts"
import { SchedulerRpcs } from "./SchedulerRpcs.ts"
import { SettingsRpcs } from "./SettingsRpcs.ts"
import { TaskRpcs } from "./TaskRpcs.ts"

/**
 * The local API of the daemon, one RPC group per feature (journey step) in its own file.
 * The CLI uses it now; the local GUI uses it later; Phase 2 carries it over WebRTC.
 *
 * The groups the daemon serves today: slice 1 core, slice 2 forge, slice 3 project, slice 4
 * agents, slice 5 requirements and discussions, slice 5b requirement refinement, slice 6a planning,
 * slice 6b scheduler, settings and task attempts. Other groups join as
 * their modules get Layers. Server and client both use this group.
 */
export class DaemonServedRpcs extends DaemonCoreRpcs.merge(
  ForgeRpcs,
  ProjectRpcs,
  AgentRpcs,
  RequirementRpcs,
  RequirementRefinementRpcs,
  PlanningRpcs,
  TaskRpcs,
  SchedulerRpcs,
  SettingsRpcs,
) {}

export class DaemonRpcs extends DaemonCoreRpcs.merge(
  ForgeRpcs,
  ProjectRpcs,
  AgentRpcs,
  RequirementRpcs,
  RequirementRefinementRpcs,
  PlanningRpcs,
  TaskRpcs,
  SchedulerRpcs,
  SettingsRpcs,
) {}
