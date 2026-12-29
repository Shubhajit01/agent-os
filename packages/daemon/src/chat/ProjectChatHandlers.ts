import { ProjectChatRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect, Stream } from "effect"
import { ProjectChat } from "./ProjectChat.ts"

/** Every chat error is `ApiError` with `code` = the tag. */
const toChatApiError = (e: TaggedFailure) => toApiError(e, "named")

/** Handlers for `ProjectChatRpcs` (docs/plans/project-chat.md). Transport-free. */
export const ProjectChatHandlersLive = ProjectChatRpcs.toLayer(
  Effect.gen(function* () {
    const chat = yield* ProjectChat
    return {
      "projectChat.messages": ({ project, before }) =>
        chat.messages(project, before).pipe(Effect.mapError(toChatApiError)),
      "projectChat.send": ({ project, text, ...modelSettings }) =>
        chat.send(project, text, modelSettings).pipe(Effect.mapError(toChatApiError)),
      "projectChat.tryReplyAgain": ({ project }) =>
        chat.tryReplyAgain(project).pipe(Effect.mapError(toChatApiError)),
      "projectChat.stopReply": ({ project }) => chat.stopReply(project),
      "projectChat.watchReply": ({ project }) =>
        chat.watchReply(project).pipe(Stream.mapError(toChatApiError)),
    }
  }),
)
