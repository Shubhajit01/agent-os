import type { ProjectChatText, ProjectId } from "@agent-os/domain"
import { Context } from "effect"
import type { AgentTool } from "../agent/index.ts"

/**
 * The tools of Agent OS that the agent of a project chat gets (docs/plans/project-chat.md). Each one
 * calls a use case that exists for the pages. A tool reads, makes a small change that the user can
 * undo, or puts a card in the chat (`ProposalCards.propose`).
 */
export class ProjectChatTools extends Context.Service<
  ProjectChatTools,
  {
    /**
     * The tools for one reply. They reach only `project`. `userMessage`: the message that the agent
     * answers; a draft that the agent starts always has these words in its text.
     */
    readonly toolsForReply: (input: {
      readonly project: ProjectId
      readonly userMessage: ProjectChatText
    }) => ReadonlyArray<AgentTool>
  }
>()("@agent-os/daemon/chat/ProjectChatTools") {}
