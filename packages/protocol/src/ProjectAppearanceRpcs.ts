import { ProjectAppearance, ProjectId } from "@agent-os/domain"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// How a project looks in the GUI sidebar. Handlers: the `project` feature; the RPC moves into
// `ProjectRpcs` when it is served.

export const ProjectAppearanceRpcs = RpcGroup.make(
  /** Sets the icon and the color that the sidebar shows for a project. */
  Rpc.make("project.setAppearance", {
    payload: { project: ProjectId, appearance: ProjectAppearance },
    error: ApiError,
  }),
)
