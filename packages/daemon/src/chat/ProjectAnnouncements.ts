import { Context, type Effect } from "effect"

/**
 * What the project tells the user on its own (docs/plans/project-chat.md). While the daemon runs, a
 * requirement that is done, a task that failed and a pause by an error become a message in the
 * chat of the project. Code makes it from a daemon event, with no agent. Events are not replayed, so
 * a restart of the daemon repeats none.
 */
export class ProjectAnnouncements extends Context.Service<
  ProjectAnnouncements,
  { readonly announceWhileTheDaemonRuns: Effect.Effect<never> }
>()("@agent-os/daemon/chat/ProjectAnnouncements") {}
