import { Layer } from "effect"
import { AgentHandlersLive } from "../../agent/index.ts"
import { ProjectChatHandlersLive } from "../../chat/index.ts"
import { FolderBrowserHandlersLive } from "../../device/index.ts"
import { SchedulerHandlersLive, TaskAttemptHandlersLive } from "../../execution/index.ts"
import { ForgeHandlersLive } from "../../forge/index.ts"
import { GuiSignInHandlersLive } from "../../gui/index.ts"
import { DaemonHandlersLive, SetupFinishedHandlersLive } from "../../lifecycle/index.ts"
import { DaemonLogHandlersLive } from "../../log/index.ts"
import { PermissionHandlersLive } from "../../permission/index.ts"
import { PlanningHandlersLive } from "../../planning/index.ts"
import { ProjectHandlersLive } from "../../project/index.ts"
import {
  RequirementHandlersLive,
  RequirementRefinementHandlersLive,
} from "../../requirement/index.ts"
import { SettingsHandlersLive } from "../../settings/index.ts"
import { ComputerSetupHandlersLive } from "../../setup/index.ts"
import { SpendingHandlersLive } from "../../spending/index.ts"
import { ProjectStateHandlersLive } from "../../state/index.ts"

/**
 * The handlers of every served RPC. Each transport serves them; a transport that serves fewer
 * RPCs (the GUI WebSocket) still gets them all, and its RPC group picks the ones it answers.
 */
export const DaemonHandlersForEveryTransport = Layer.mergeAll(
  DaemonHandlersLive,
  DaemonLogHandlersLive,
  ForgeHandlersLive,
  ProjectHandlersLive,
  AgentHandlersLive,
  RequirementHandlersLive,
  RequirementRefinementHandlersLive,
  PlanningHandlersLive,
  SchedulerHandlersLive,
  SettingsHandlersLive,
  TaskAttemptHandlersLive,
  GuiSignInHandlersLive,
  ProjectStateHandlersLive,
  FolderBrowserHandlersLive,
  PermissionHandlersLive,
  SpendingHandlersLive,
  SetupFinishedHandlersLive,
  ComputerSetupHandlersLive,
  ProjectChatHandlersLive,
)
