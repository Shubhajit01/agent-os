import { describe, expect, test } from "bun:test"
import { Effect, Stream } from "effect"
import type { DaemonClient } from "./daemon-client.ts"
import { createKeptAnswers, type DaemonQuestion, daemonClientWith } from "./kept-answers.ts"

const noDaemon = {} as DaemonClient

/** A question whose answers the test gives, in the order that they were asked. */
const questionAnsweredByTheTest = (rules: Partial<DaemonQuestion<string>> = {}) => {
  const askedTimes: Array<ReturnType<typeof Promise.withResolvers<string>>> = []
  const question: DaemonQuestion<string> = {
    key: "requirements",
    ask: () => {
      const asked = Promise.withResolvers<string>()
      askedTimes.push(asked)
      return Effect.promise(() => asked.promise)
    },
    ...rules,
  }
  const answer = (time: number, text: string) => askedTimes[time]?.resolve(text)
  return { question, askedTimes, answer }
}

describe("createKeptAnswers", () => {
  test("keeps an old answer until the new one comes", async () => {
    const { question, answer } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    expect(keptAnswers.keptAnswerTo(question)).toBeUndefined()
    const first = keptAnswers.askUnlessNew(question)
    answer(0, "old")
    await first
    const second = keptAnswers.askUnlessNew(question)
    expect(keptAnswers.keptAnswerTo(question)?.answer).toBe("old")
    answer(1, "new")
    await second
    expect(keptAnswers.keptAnswerTo(question)?.answer).toBe("new")
  })

  test("an earlier question that answers late does not replace the newer answer", async () => {
    const { question, answer } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    const first = keptAnswers.askUnlessNew(question)
    const second = keptAnswers.askUnlessNew(question)
    answer(1, "new")
    await second
    answer(0, "old")
    await first
    expect(keptAnswers.keptAnswerTo(question)?.answer).toBe("new")
  })

  test("a new answer that says the same is the kept object, so a screen does not draw it again", async () => {
    const keptAnswers = createKeptAnswers(noDaemon)
    const question = {
      key: "tasks",
      ask: () => Effect.sync(() => [{ id: "tsk_1", needs: ["api"] }]),
    }
    const first = await keptAnswers.askUnlessNew(question)
    const second = await keptAnswers.askUnlessNew(question)
    expect(second.answer).toBe(first.answer)
  })

  test("preloads share one running question", () => {
    const { question, askedTimes } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    keptAnswers.preload(question)
    keptAnswers.preload(question)
    expect(askedTimes).toHaveLength(1)
  })

  test("a slow question is asked again only when its answer is not new any more", async () => {
    const { question, askedTimes, answer } = questionAnsweredByTheTest({
      answerIsNewForMillis: 60_000,
    })
    let now = 0
    const keptAnswers = createKeptAnswers(noDaemon, () => now)
    keptAnswers.preload(question)
    const sameAnswer = keptAnswers.askUnlessNew(question)
    answer(0, "models")
    expect((await sameAnswer).answer).toBe("models")
    now = 59_999
    void keptAnswers.askUnlessNew(question)
    expect(askedTimes).toHaveLength(1)
    now = 60_000
    void keptAnswers.askUnlessNew(question)
    expect(askedTimes).toHaveLength(2)
  })

  test("an answer that is not worth keeping is asked again at once", async () => {
    const { question, askedTimes, answer } = questionAnsweredByTheTest({
      answerIsNewForMillis: 60_000,
      isWorthKeeping: (text) => text !== "not signed in",
    })
    const keptAnswers = createKeptAnswers(noDaemon)
    const first = keptAnswers.askUnlessNew(question)
    answer(0, "not signed in")
    await first
    expect(keptAnswers.keptAnswerTo(question)).toBeUndefined()
    void keptAnswers.askUnlessNew(question)
    expect(askedTimes).toHaveLength(2)
  })

  test("a preload that still runs can be shown when it ends", async () => {
    const { question, answer } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    keptAnswers.preload(question)
    const running = keptAnswers.runningAnswerTo(question)
    answer(0, "requirements")
    expect((await running)?.answer).toBe("requirements")
    expect(keptAnswers.runningAnswerTo(question)).toBeUndefined()
  })

  test("a forgotten answer does not come back, also when it was still on its way", async () => {
    const { question, answer } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    const fromBeforeTheSave = keptAnswers.askUnlessNew(question)
    keptAnswers.forgetAfterChange()
    answer(0, "old")
    await fromBeforeTheSave
    expect(keptAnswers.keptAnswerTo(question)).toBeUndefined()
  })

  test("the answer to a slow question stays after a change", async () => {
    const { question, answer } = questionAnsweredByTheTest({ answerIsNewForMillis: 60_000 })
    const keptAnswers = createKeptAnswers(noDaemon)
    const models = keptAnswers.askUnlessNew(question)
    answer(0, "models")
    await models
    keptAnswers.forgetAfterChange()
    expect(keptAnswers.keptAnswerTo(question)?.answer).toBe("models")
  })

  test("a question that is kept ready is asked once, and again after each change", async () => {
    const { question, askedTimes, answer } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    keptAnswers.keepReady([question])
    keptAnswers.keepReady([question])
    await Bun.sleep(1)
    expect(askedTimes).toHaveLength(1)
    answer(0, "old")
    await keptAnswers.runningAnswerTo(question)
    keptAnswers.forgetAfterChange()
    expect(keptAnswers.keptAnswerTo(question)).toBeUndefined()
    await Bun.sleep(1)
    expect(askedTimes).toHaveLength(2)
    answer(1, "new")
    await keptAnswers.runningAnswerTo(question)
    expect(keptAnswers.keptAnswerTo(question)?.answer).toBe("new")
  })

  test("the questions that are kept ready wait for the open page, and go one at a time", async () => {
    const openPage = questionAnsweredByTheTest({ key: "home" })
    const tasks = questionAnsweredByTheTest({ key: "tasks" })
    const activity = questionAnsweredByTheTest({ key: "activity" })
    const keptAnswers = createKeptAnswers(noDaemon)
    void keptAnswers.askUnlessNew(openPage.question)
    keptAnswers.keepReady([openPage.question, tasks.question, activity.question])
    await Bun.sleep(1)
    expect(tasks.askedTimes).toHaveLength(0)
    openPage.answer(0, "home")
    await Bun.sleep(1)
    expect(tasks.askedTimes).toHaveLength(1)
    expect(activity.askedTimes).toHaveLength(0)
    tasks.answer(0, "tasks")
    await Bun.sleep(1)
    expect(activity.askedTimes).toHaveLength(1)
    expect(openPage.askedTimes).toHaveLength(1)
  })

  test("after a change, the questions that are kept ready still go one at a time", async () => {
    const tasks = questionAnsweredByTheTest({ key: "tasks" })
    const activity = questionAnsweredByTheTest({ key: "activity" })
    const keptAnswers = createKeptAnswers(noDaemon)
    keptAnswers.keepReady([tasks.question, activity.question])
    await Bun.sleep(1)
    keptAnswers.forgetAfterChange()
    await Bun.sleep(1)
    tasks.answer(0, "from before the change")
    await Bun.sleep(1)
    expect(activity.askedTimes).toHaveLength(0)
    tasks.answer(1, "from after the change")
    await Bun.sleep(1)
    expect(activity.askedTimes).toHaveLength(1)
  })

  test("a question that is no longer kept ready is not asked after a change", async () => {
    const { question, askedTimes } = questionAnsweredByTheTest()
    const keptAnswers = createKeptAnswers(noDaemon)
    keptAnswers.keepReady([question])
    keptAnswers.keepReady([])
    keptAnswers.forgetAfterChange()
    await Bun.sleep(1)
    expect(askedTimes).toHaveLength(0)
  })

  test("a failed preload is forgotten, and the screen asks again", async () => {
    let timesAsked = 0
    const question: DaemonQuestion<string> = {
      key: "requirements",
      answerIsNewForMillis: 60_000,
      ask: () => {
        timesAsked += 1
        return timesAsked === 1 ? Effect.fail("no connection") : Effect.succeed("requirements")
      },
    }
    const keptAnswers = createKeptAnswers(noDaemon)
    keptAnswers.preload(question)
    await Bun.sleep(1)
    expect((await keptAnswers.askUnlessNew(question)).answer).toBe("requirements")
  })
})

describe("daemonClientWith", () => {
  test("runs after each call ends, before the caller goes on, also after a failure", async () => {
    const order: Array<string> = []
    const daemon = {
      "agent.list": () => Effect.succeed([]),
      "forge.disconnect": () => Effect.fail("no forge"),
      "requirement.chatTurn": () => Stream.make("reply"),
    } as unknown as DaemonClient
    const client = daemonClientWith(() => order.push("ended"), daemon)
    const say = (words: string) => Effect.sync(() => order.push(words))
    await Effect.runPromise(Effect.andThen(client["agent.list"](), say("agents")))
    await Effect.runPromise(
      Effect.matchEffect(client["forge.disconnect"](), {
        onSuccess: () => say("disconnected"),
        onFailure: () => say("failed"),
      }),
    )
    const turn = client["requirement.chatTurn"]({} as never)
    await Effect.runPromise(Effect.andThen(Stream.runDrain(turn), say("replied")))
    expect(order).toEqual(["ended", "agents", "ended", "failed", "ended", "replied"])
  })
})

test("a saved answer does not come back after a newer answer", async () => {
  let asks = 0
  const question: DaemonQuestion<string> = {
    key: "plan limits of claude",
    ask: () => Effect.sync(() => (++asks === 1 ? "58%" : "not signed in")),
    askSaved: () => Effect.succeed("saved: 10%"),
    isWorthKeeping: (answer) => answer !== "not signed in",
  }
  const keptAnswers = createKeptAnswers({} as DaemonClient)
  await keptAnswers.keepSavedAnswer(question)
  await keptAnswers.askUnlessNew(question)
  await keptAnswers.askUnlessNew(question)
  await keptAnswers.keepSavedAnswer(question)
  await Bun.sleep(0)
  expect(keptAnswers.keptAnswerTo(question)).toBeUndefined()
})
