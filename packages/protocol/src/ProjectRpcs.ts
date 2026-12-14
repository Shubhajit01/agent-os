import { ProjectId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Step 4: project
export const ProjectSummary = Schema.Struct({
  id: ProjectId,
  path: Schema.String,
  forgeRepo: Schema.optionalKey(Schema.String),
})

export const ProjectRpcs = RpcGroup.make(
  Rpc.make("project.init", {
    payload: { path: Schema.String },
    success: ProjectSummary,
    error: ApiError,
  }),
  Rpc.make("project.list", { success: Schema.Array(ProjectSummary) }),
)
