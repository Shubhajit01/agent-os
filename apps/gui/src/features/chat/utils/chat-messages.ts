import type {
  ProjectAnnouncement,
  ProjectChatContent,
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

/** An entry that the project puts in the chat besides the talk: news, a card, or a pause. */
export type ProjectEntry = Extract<
  ProjectChatContent,
  { _tag: "Announcement" | "Proposal" | "WorkPausedFromChat" }
>

export const projectEntryOf = (content: ProjectChatContent): ProjectEntry | undefined =>
  content._tag === "Announcement" ||
  content._tag === "Proposal" ||
  content._tag === "WorkPausedFromChat"
    ? content
    : undefined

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

/** What a newer entry can make history: news about the same thing, or a later pause from the chat. */
const subjectOfEntry = (content: ProjectChatContent): string | undefined => {
  if (content._tag === "Announcement") return subjectOf(content.announcement)
  return content._tag === "WorkPausedFromChat" ? content._tag : undefined
}

/** The entries that no newer one replaces. Only they offer a button. */
export const newestEntryOfEachSubject = (
  messages: ReadonlyArray<ProjectChatMessage>,
): ReadonlySet<ProjectChatMessageId> => {
  const newest = new Map(
    messages.flatMap(({ id, content }) => {
      const subject = subjectOfEntry(content)
      return subject === undefined ? [] : [[subject, id] as const]
    }),
  )
  return new Set(newest.values())
}
