import type {
  ProjectAnnouncement,
  ProjectChatMessage,
  ProjectChatMessageId,
  RequirementId,
} from "@agent-os/domain"

/** The messages of the older pages, then those of the newest page, each one once. */
export const joinOlderAndNewestMessages = (
  older: ReadonlyArray<ProjectChatMessage>,
  newest: ReadonlyArray<ProjectChatMessage>,
): ReadonlyArray<ProjectChatMessage> => {
  const newestIds = new Set(newest.map(({ id }) => id))
  return [...older.filter(({ id }) => !newestIds.has(id)), ...newest]
}

/**
 * Every message that was loaded, oldest first. The newest page moves on with each new message, so the
 * ones it drops stay from `shown`.
 */
export const keepEveryLoadedMessage = (
  olderPages: ReadonlyArray<ProjectChatMessage>,
  shown: ReadonlyArray<ProjectChatMessage>,
  newestPage: ReadonlyArray<ProjectChatMessage>,
): ReadonlyArray<ProjectChatMessage> =>
  joinOlderAndNewestMessages(joinOlderAndNewestMessages(olderPages, shown), newestPage)

/** Whether the last message of the user has its reply in the loaded chat. */
export const lastMessageHasItsReply = (messages: ReadonlyArray<ProjectChatMessage>): boolean => {
  const newestFirst = [...messages].reverse().map(({ content }) => content._tag)
  const firstOfThese = newestFirst.find((tag) => tag === "UserMessage" || tag === "AgentReply")
  return firstOfThese === "AgentReply"
}

/**
 * The draft that the reply to `sent` started, when it started only one. Its panel opens on its own.
 */
export const onlyDraftStartedAfter = (
  messages: ReadonlyArray<ProjectChatMessage>,
  sent: ProjectChatMessageId,
): RequirementId | undefined => {
  const sentAt = messages.findIndex(({ id }) => id === sent)
  if (sentAt === -1) return undefined
  const drafts = messages
    .slice(sentAt + 1)
    .flatMap(({ content }) => (content._tag === "DraftStarted" ? [content.requirement] : []))
  return drafts.length === 1 ? drafts[0] : undefined
}

/** What an announcement is about: a newer one about the same thing makes the older one history. */
const subjectOf = (announcement: ProjectAnnouncement): string => {
  switch (announcement._tag) {
    case "EveryRequirementDone":
    case "WorkPaused":
      return announcement._tag
    case "RequirementDone":
      return announcement.requirement
    case "TaskFailed":
      return announcement.task
  }
}

/** The announcements that no newer one replaces. Only they offer a button. */
export const newestAnnouncementOfEachSubject = (
  messages: ReadonlyArray<ProjectChatMessage>,
): ReadonlySet<ProjectChatMessageId> => {
  const newest = new Map(
    messages.flatMap(({ id, content }) =>
      content._tag === "Announcement" ? [[subjectOf(content.announcement), id] as const] : [],
    ),
  )
  return new Set(newest.values())
}
