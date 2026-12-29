import { ApiError, ProjectChatRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect, Stream } from "effect"
import { ProposedChangeFailed } from "./Errors.ts"
import { ProjectChat } from "./ProjectChat.ts"
import { ProposalCards } from "./ProposalCards.ts"

/** Every chat error is `ApiError` with `code` = the tag. */
const toChatApiError = (e: TaggedFailure) => toApiError(e, "named")

/** A change that failed keeps the code and the words of its own error, as on the normal page. */
const toCardApiError = (e: TaggedFailure) =>
  e instanceof ProposedChangeFailed
    ? new ApiError({ code: e.errorCode, message: e.reason })
    : toChatApiError(e)

/** Handlers for `ProjectChatRpcs` (docs/project-chat.md). Transport-free. */
export const ProjectChatHandlersLive = ProjectChatRpcs.toLayer(
  Effect.gen(function* () {
    const chat = yield* ProjectChat
    const cards = yield* ProposalCards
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
      "projectChat.confirmCard": ({ card }) =>
        cards.confirm(card).pipe(Effect.mapError(toCardApiError)),
      "projectChat.declineCard": ({ card }) =>
        cards.decline(card).pipe(Effect.mapError(toChatApiError)),
    }
  }),
)
