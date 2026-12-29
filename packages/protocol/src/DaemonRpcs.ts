import { AgentRpcs } from "./AgentRpcs.ts"
import { ComputerSetupRpcs } from "./ComputerSetupRpcs.ts"
import { DaemonCoreRpcs } from "./DaemonCoreRpcs.ts"
import { DaemonLogRpcs } from "./DaemonLogRpcs.ts"
import { DeviceRpcs } from "./DeviceRpcs.ts"
import { ForgeRpcs } from "./ForgeRpcs.ts"
import { GuiSignInRpcs } from "./GuiSignInRpcs.ts"
import { PermissionRpcs } from "./PermissionRpcs.ts"
import { PlanningRpcs } from "./PlanningRpcs.ts"
import { ProjectChatRpcs } from "./ProjectChatRpcs.ts"
import { ProjectRpcs } from "./ProjectRpcs.ts"
import { ProjectStateRpcs } from "./ProjectStateRpcs.ts"
import { RequirementRefinementRpcs } from "./RequirementRefinementRpcs.ts"
import { RequirementRpcs } from "./RequirementRpcs.ts"
import { SchedulerRpcs } from "./SchedulerRpcs.ts"
import { SettingsRpcs } from "./SettingsRpcs.ts"
import { SetupRpcs } from "./SetupRpcs.ts"
import { SpendingRpcs } from "./SpendingRpcs.ts"
import { TaskRpcs } from "./TaskRpcs.ts"

/**
 * The local API of the daemon, one RPC group per feature (journey step) in its own file.
 * The CLI uses it now; the local GUI uses it later; Phase 2 carries it over WebRTC.
 *
 * The groups the daemon serves today: slice 1 core, slice 2 forge, slice 3 project, slice 4
 * agents, slice 5 requirements and discussions, slice 5b requirement refinement, slice 6a planning,
 * slice 6b scheduler, settings and task attempts, the GUI sign-in link, the GUI watch and history, the GUI folder picker, permissions, and setup (`Ready` once the
 * daemon runs in full). Other groups join as
 * their modules get Layers. Server and client both use this group.
 */
export class DaemonServedRpcs extends DaemonCoreRpcs.merge(
  DaemonLogRpcs,
  ForgeRpcs,
  ProjectRpcs,
  AgentRpcs,
  RequirementRpcs,
  RequirementRefinementRpcs,
  PlanningRpcs,
  TaskRpcs,
  SchedulerRpcs,
  SettingsRpcs,
  GuiSignInRpcs,
  ProjectStateRpcs,
  DeviceRpcs,
  PermissionRpcs,
  SpendingRpcs,
  SetupRpcs,
  ComputerSetupRpcs,
  ProjectChatRpcs,
) {}

export class DaemonRpcs extends DaemonCoreRpcs.merge(
  DaemonLogRpcs,
  ForgeRpcs,
  ProjectRpcs,
  AgentRpcs,
  RequirementRpcs,
  RequirementRefinementRpcs,
  PlanningRpcs,
  TaskRpcs,
  SchedulerRpcs,
  SettingsRpcs,
  ProjectStateRpcs,
  DeviceRpcs,
  SetupRpcs,
  GuiSignInRpcs,
  PermissionRpcs,
  SpendingRpcs,
  ComputerSetupRpcs,
  ProjectChatRpcs,
) {}

/**
 * What the local GUI may call over the WebSocket (docs/plans/local-gui.md, D4): the whole API less
 * the forge token (`task.gitCredential`, for git only) and the sign-in link
 * (`gui.createSignInLink`: a page that can make its own codes needs none). The GUI gets
 * `daemon.shutdown`: the owner asked for a stop button (2026-12-26).
 */
export const rpcsTheGuiNeverGets = ["task.gitCredential", "gui.createSignInLink"] as const

export class DaemonGuiRpcs extends DaemonRpcs.omit(...rpcsTheGuiNeverGets) {}

/** What the WebSocket serves to the GUI today: the served RPCs less `rpcsTheGuiNeverGets`. */
export class DaemonGuiServedRpcs extends DaemonServedRpcs.omit(...rpcsTheGuiNeverGets) {}

/**
 * What a daemon in setup mode serves on its Unix socket (D7): stop, the tool check, the sign-in
 * link and setup. No `daemon.status`: it names the device, whose id is not made before setup.
 */
export class SetupDaemonServedRpcs extends DaemonCoreRpcs.omit(
  "daemon.status",
  "daemon.restartInNewProcess",
).merge(GuiSignInRpcs, SetupRpcs) {}

/** What a daemon in setup mode serves to the GUI: setup and the tool check. */
export class SetupDaemonGuiServedRpcs extends SetupDaemonServedRpcs.omit(
  "daemon.shutdown",
  "gui.createSignInLink",
) {}
