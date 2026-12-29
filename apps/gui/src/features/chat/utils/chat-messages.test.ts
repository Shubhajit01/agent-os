import { expect, test } from "bun:test"
import type {
  ProjectChatContent,
  ProjectChatMessage,
  ProjectChatMessageId,
  ProjectChatText,
  RequirementId,
  TaskId,
} from "@agent-os/domain"
import { DateTime } from "effect"
import {
  joinOlderAndNewestMessages,
  keepEveryLoadedMessage,
  lastMessageHasItsReply,
  newestAnnouncementOfEachSubject,
  onlyDraftStartedAfter,
} from "./chat-messages.ts"

const message = (id: string, content: ProjectChatContent): ProjectChatMessage => ({
  id: id as ProjectChatMessageId,
  content,
  at: DateTime.makeUnsafe(0),
})
const text = "x" as ProjectChatText
const asked = message("m1", { _tag: "UserMessage", text })
const replied = message("m3", { _tag: "AgentReply", text })
const draft = (id: string) =>
  message(id, { _tag: "DraftStarted", requirement: `req_${id}` as RequirementId })

test("a message of an older page that is also in the newest page shows once", () => {
  expect(joinOlderAndNewestMessages([asked, draft("m2")], [draft("m2"), replied])).toHaveLength(3)
})

test("a message that the newest page dropped stays, in its place", () => {
  const shown = [draft("m2"), draft("m3")]
  expect(
    keepEveryLoadedMessage([asked], shown, [draft("m3"), draft("m4")]).map(({ id }) => id),
  ).toEqual(["m1", "m2", "m3", "m4"].map((id) => id as ProjectChatMessageId))
})

test("a reply after the last message of the user answers it", () => {
  expect(lastMessageHasItsReply([asked, draft("m2")])).toBe(false)
  expect(lastMessageHasItsReply([asked, draft("m2"), replied])).toBe(true)
  expect(lastMessageHasItsReply([asked, replied, message("m4", asked.content)])).toBe(false)
})

test("the panel of a draft opens on its own only when the reply started one draft", () => {
  const sent = asked.id
  expect(onlyDraftStartedAfter([asked, draft("m2"), replied], sent)).toBe("req_m2" as RequirementId)
  expect(onlyDraftStartedAfter([asked, draft("m2"), draft("m4")], sent)).toBeUndefined()
  expect(onlyDraftStartedAfter([draft("m2")], sent)).toBeUndefined()
})

test("only the newest announcement about one thing offers its button", () => {
  const failed = (id: string, task: string) =>
    message(id, {
      _tag: "Announcement",
      announcement: { _tag: "TaskFailed", task: task as TaskId, reason: "x" },
    })
  const newest = newestAnnouncementOfEachSubject([
    failed("m1", "a"),
    failed("m2", "b"),
    failed("m3", "a"),
  ])
  expect([...newest].map(String).sort()).toEqual(["m2", "m3"])
})
