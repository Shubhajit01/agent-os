import { AgentRpcs } from "./AgentRpcs.ts"
import { DaemonCoreRpcs } from "./DaemonCoreRpcs.ts"
import { ForgeRpcs } from "./ForgeRpcs.ts"
import { ProjectRpcs } from "./ProjectRpcs.ts"
import { RequirementRpcs } from "./RequirementRpcs.ts"
import { TaskRpcs } from "./TaskRpcs.ts"

/**
 * The local API of the daemon, one RPC group per feature (journey step) in its own file.
 * The CLI uses it now; the local GUI uses it later; Phase 2 carries it over WebRTC.
 *
 * The groups the daemon serves today: slice 1 core and slice 2 forge. Other groups join as
 * their modules get Layers. Server and client both use this group.
 */
export class DaemonServedRpcs extends DaemonCoreRpcs.merge(ForgeRpcs) {}

export class DaemonRpcs extends DaemonCoreRpcs.merge(
  ForgeRpcs,
  ProjectRpcs,
  AgentRpcs,
  RequirementRpcs,
  TaskRpcs,
) {}
