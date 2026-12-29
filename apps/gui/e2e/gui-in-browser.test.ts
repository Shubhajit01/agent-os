import { Database } from "bun:sqlite"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { appendFile, mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  Consent,
  type DaemonRunEnding,
  DeviceGuard,
  DeviceGuardLive,
  DeviceIdentitySqlite,
  guiHandoverEnvironment,
  HomeAt,
  IdGeneratorLive,
  ProjectRegistry,
  ProjectRegistrySqlite,
  ProjectStateStore,
  ProjectStateStoreSqlite,
  Spending,
  SpendingSqlite,
  StateDatabaseSqlite,
  serveDaemon,
  serveDaemonWithSetupMode,
  socketAnswers,
} from "@agent-os/daemon"
import {
  AgentName,
  type AgentUpdate,
  type AutonomyLevel,
  type Contract,
  type DiscussionId,
  type ProjectId,
  type RepoPath,
  type RequirementId,
  type RequirementMessageText,
  type RequirementText,
  type RequirementVersion,
  type SetupPartState,
  type TaskId,
  type UserId,
} from "@agent-os/domain"
import { DaemonServedRpcs, SetupDaemonServedRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { ConfigProvider, DateTime, Duration, Effect, Fiber, Layer, Redacted, Schema } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { type Browser, chromium, type Page } from "playwright"
import { watchDaemonRequests } from "./daemon-requests.ts"
import {
  computerSetupWith,
  fakeComputerSetup,
  NEW_COMPUTER,
  READY_COMPUTER,
} from "./fake-computer-setup.ts"
import { answerMergedCodeRequests, type FakeMergedCode } from "./fake-merged-code.ts"

/** The heading in the middle of a project's Home. */
const HOME_GREETING = /^Good (morning|afternoon|evening)\. What do you want to do\?$/

const guiFolder = join(import.meta.dir, "..")
const fakeAcpAgent = join(
  guiFolder,
  "../../packages/daemon/src/agent/live/fixtures/fake-acp-agent.ts",
)
let root: string
/** The user's home folder, where "Add a project" starts; outside `root`, which setup wants empty. */
let userHome: string
let browser: Browser
let daemonFiber: Fiber.Fiber<unknown, unknown>

const env = () => HomeAt(root, userHome).pipe(Layer.provideMerge(BunServices.layer))
const socket = () => join(root, "daemon.sock")
const UnixSocketRpcs = DaemonServedRpcs

const callOverUnixSocket = <A, E>(
  use: (
    client: RpcClient.FromGroup<typeof UnixSocketRpcs, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.flatMap(RpcClient.make(UnixSocketRpcs), use).pipe(
      Effect.scoped,
      Effect.provide(
        RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
          Layer.provide(RpcSerialization.layerNdjson),
          Layer.provide(BunSocket.layerNet({ path: socket() })),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

const SEEDED_PROJECT = "prj_01JGQ5000000000000000000P1" as ProjectId
const PROJECT_WITHOUT_REQUIREMENT = "prj_01JGQ5000000000000000000P2" as ProjectId

/** The daemon's state database, for a test that puts state in it before the page reads it. */
const stateDatabaseForSeeding = () =>
  Layer.mergeAll(ProjectRegistrySqlite, ProjectStateStoreSqlite).pipe(
    Layer.provideMerge(DeviceIdentitySqlite),
    Layer.provideMerge(IdGeneratorLive),
    Layer.provideMerge(StateDatabaseSqlite),
    Layer.provideMerge(DeviceGuardLive),
    Layer.provideMerge(env()),
  )

/** One project with a draft that has an open question, and a second draft, as Home shows them. */
const seedHomeRequirements = () =>
  Effect.gen(function* () {
    const registry = yield* ProjectRegistry
    const state = yield* ProjectStateStore
    yield* registry.save({
      id: SEEDED_PROJECT,
      repo: join(userHome, "code", "shop-web"),
      name: "shop-api",
      createdAt: DateTime.makeUnsafe("2026-12-25T00:00:00Z"),
      forge: {
        provider: "gitea",
        url: "http://127.0.0.1:3330",
        owner: "agent-os",
        name: "shop-api",
        branch: "main",
      },
    })
    yield* registry.save({
      id: PROJECT_WITHOUT_REQUIREMENT,
      repo: join(userHome, "code", "blog"),
      name: "blog",
      createdAt: DateTime.makeUnsafe("2026-12-25T00:00:01Z"),
      forge: {
        provider: "gitea",
        url: "http://127.0.0.1:3330",
        owner: "agent-os",
        name: "blog",
        branch: "main",
      },
    })
    const actor = { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId } as const
    const apply = (change: Parameters<typeof state.applyChange>[1]) =>
      state.applyChange(SEEDED_PROJECT, change, actor)
    yield* apply({
      type: "requirement.created",
      payload: {
        requirement: "req_01JGQ5000000000000000000R1" as RequirementId,
        text: "Export tasks as CSV" as RequirementText,
      },
    })
    yield* apply({
      type: "discussion.opened",
      payload: {
        discussion: "dsc_01JGQ5000000000000000000D1" as DiscussionId,
        requirement: "req_01JGQ5000000000000000000R1" as RequirementId,
        question: "If the export fails half-way, should the partial file stay?",
        blocks: [],
      },
    })
    yield* apply({
      type: "requirement.created",
      payload: {
        requirement: "req_01JGQ5000000000000000000R2" as RequirementId,
        text: "Rate-limit the public API" as RequirementText,
      },
    })
    yield* apply({
      type: "requirement.message",
      payload: {
        requirement: "req_01JGQ5000000000000000000R2" as RequirementId,
        role: "user",
        text: "Per API key, 600 a minute." as RequirementMessageText,
      },
    })
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

const SHAPED_DRAFT = "req_01JGQ5000000000000000000R3" as RequirementId

/** A draft whose structured form is longer than a short window, as an agent shapes it. */
const seedLongShapedDraft = (draft = SHAPED_DRAFT) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    const actor = { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId } as const
    yield* state.applyChange(
      SEEDED_PROJECT,
      {
        type: "requirement.created",
        payload: {
          requirement: draft,
          text: "Cut silent parts of a recording" as RequirementText,
        },
      },
      actor,
    )
    yield* state.applyChange(
      SEEDED_PROJECT,
      {
        type: "requirement.shaped",
        payload: {
          requirement: draft,
          structured: {
            goal: "Find the silent and repeated parts of a screen recording and list them as cuts.",
            acceptanceCriteria: Array.from(
              { length: 8 },
              (_, index) => `Criterion ${index + 1}: the cut list keeps the parts in time order.`,
            ),
            constraints: ["Python 3.12 and FastAPI.", "The cut list format is fixed."],
            outOfScope: ["Rendering the final video.", "The recording client."],
          },
        },
      },
      actor,
    )
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

const CSV_EXPORT = "req_01JGQ5000000000000000000R1" as RequirementId

/** A chat with an agent that gives its cost, and one with an agent that gives only tokens. */
const seedAgentRuns = () =>
  Effect.gen(function* () {
    const spending = yield* Spending
    const work = { _tag: "RequirementChat", requirement: CSV_EXPORT } as const
    const recordClaude = yield* spending.recorderForNewRun({
      project: SEEDED_PROJECT,
      agent: AgentName.make("claude"),
      work,
    })
    yield* recordClaude({ totalTokens: 40_000, cost: { amount: 1.25, currency: "USD" } }, {})
    const recordCodex = yield* spending.recorderForNewRun({
      project: SEEDED_PROJECT,
      agent: AgentName.make("codex"),
      work: { _tag: "Planning", requirement: CSV_EXPORT },
    })
    yield* recordCodex({ totalTokens: 2_000_000 }, {})
  }).pipe(Effect.provide(SpendingSqlite.pipe(Layer.provideMerge(stateDatabaseForSeeding()))))

const addFakeAgentAs = (name: string, ...modes: ReadonlyArray<string>) =>
  callOverUnixSocket((client) =>
    client["agent.add"]({
      name: AgentName.make(name),
      launch: { _tag: "Acp", command: process.execPath, args: [fakeAcpAgent, ...modes] },
    }),
  )

const removeAgent = (name: string) =>
  callOverUnixSocket((client) => client["agent.remove"]({ name: AgentName.make(name) }))

const showUsageView = (page: Page, view: "Tokens" | "Limits") =>
  page.getByRole("radiogroup", { name: "View" }).getByRole("radio", { name: view }).click()

const changeAgentRuns = (change: string) => {
  const database = new Database(join(root, "agent-os.sqlite"))
  database.run(change)
  database.close()
}
const makeAgentRunsUnreadable = () =>
  changeAgentRuns("UPDATE agent_runs SET usage = 'broken ' || usage")
const makeAgentRunsReadable = () =>
  changeAgentRuns("UPDATE agent_runs SET usage = substr(usage, length('broken ') + 1)")

const LOCKED_REQUIREMENT = "req_01JGQ5000000000000000000R5" as RequirementId

/** A requirement that is locked and has no plan. */
const seedLockedRequirement = (requirement = LOCKED_REQUIREMENT) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    const actor = { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId } as const
    const apply = (change: Parameters<typeof state.applyChange>[1]) =>
      state.applyChange(SEEDED_PROJECT, change, actor)
    yield* apply({
      type: "requirement.created",
      payload: { requirement, text: "Print a receipt" as RequirementText },
    })
    yield* apply({
      type: "requirement.shaped",
      payload: {
        requirement,
        structured: {
          goal: "The shop prints a receipt.",
          acceptanceCriteria: ["The receipt shows the total."],
          constraints: [],
          outOfScope: [],
        },
      },
    })
    yield* apply({
      type: "requirement.locked",
      payload: { requirement },
    })
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

const seedPlannedTask = (
  requirement: RequirementId,
  task: TaskId,
  provides: ReadonlyArray<Contract> = [],
  written = "src/receipt.ts" as RepoPath,
) =>
  Effect.gen(function* () {
    yield* (yield* ProjectStateStore).applyChange(
      SEEDED_PROJECT,
      {
        type: "task.planned",
        payload: {
          task,
          requirement,
          version: 1 as RequirementVersion,
          spec: {
            title: "Print the total",
            instructions: "Print it.",
            acceptanceCriteria: ["The receipt shows the total."],
            provides,
            needs: [],
            uses: [],
            alters: [],
            writes: [written],
          },
        },
      },
      { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId },
    )
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

const startPlannedTask = (task: TaskId) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    yield* state.claim(SEEDED_PROJECT, task, Duration.minutes(5))
    yield* state.applyChange(
      SEEDED_PROJECT,
      { type: "task.started", payload: { task, attempt: 1 } },
      { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId },
    )
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

/** A task of a locked requirement that an agent of this computer works on. */
const seedRunningTask = (requirement: RequirementId, task: TaskId) =>
  Effect.andThen(seedPlannedTask(requirement, task), startPlannedTask(task))

const failRunningTask = (task: TaskId, note: string) =>
  Effect.gen(function* () {
    yield* (yield* ProjectStateStore).applyChange(
      SEEDED_PROJECT,
      { type: "task.failed", payload: { task, note } },
      { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId },
    )
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

/** A task whose first attempt failed for $0.75, and whose second attempt was merged for $0.25. */
const seedTaskMergedAfterFailedAttempt = (requirement: RequirementId, task: TaskId) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    const spending = yield* Spending
    const actor = { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId } as const
    const apply = (change: Parameters<typeof state.applyChange>[1]) =>
      state.applyChange(SEEDED_PROJECT, change, actor)
    const startAttemptThatCosts = (attempt: number, amount: number) =>
      Effect.gen(function* () {
        yield* state.claim(SEEDED_PROJECT, task, Duration.minutes(5))
        yield* apply({ type: "task.started", payload: { task, attempt } })
        const record = yield* spending.recorderForNewRun({
          project: SEEDED_PROJECT,
          agent: AgentName.make("claude"),
          work: { _tag: "TaskAttempt", requirement, task, attempt },
        })
        yield* record({ totalTokens: 1_000, cost: { amount, currency: "USD" } }, {})
      })
    yield* startAttemptThatCosts(1, 0.75)
    yield* apply({ type: "task.attempt.failed", payload: { task, note: "bad answer" } })
    yield* startAttemptThatCosts(2, 0.25)
    yield* apply({
      type: "task.verified",
      payload: { task, pullRequest: { title: "feat: print the total", body: "" } },
    })
    yield* apply({ type: "pr.linked", payload: { task, pr: 1, url: "http://forge/pulls/1" } })
    yield* apply({
      type: "task.done",
      payload: { task, result: { kind: "merged", commit: "abc" } },
    })
  }).pipe(Effect.provide(SpendingSqlite.pipe(Layer.provideMerge(stateDatabaseForSeeding()))))

const seedQuestionThatBlocks = (requirement: RequirementId, task: TaskId) =>
  Effect.gen(function* () {
    const state = yield* ProjectStateStore
    yield* state.applyChange(
      SEEDED_PROJECT,
      {
        type: "discussion.opened",
        payload: {
          discussion: "dsc_01JGQ5000000000000000000D8" as DiscussionId,
          requirement,
          question: "Which currency?",
          blocks: [task],
        },
      },
      { kind: "user", id: "usr_01JGQ5000000000000000000V1" as UserId },
    )
  }).pipe(Effect.provide(stateDatabaseForSeeding()))

/** One more line in the run log of the task's first attempt, as the daemon writes it. */
const writeAgentUpdate = async (task: TaskId, update: AgentUpdate) => {
  const folder = join(root, "runs", SEEDED_PROJECT, task)
  await mkdir(folder, { recursive: true })
  await appendFile(
    join(folder, "1.jsonl"),
    `${JSON.stringify({ at: new Date().toISOString(), update })}\n`,
  )
}

const chooseLevelOfSeededProject = (autonomy: AutonomyLevel) =>
  callOverUnixSocket((client) =>
    client["permission.setAutonomy"]({ project: SEEDED_PROJECT, autonomy }),
  )

const newSignInLink = async () =>
  Redacted.value((await callOverUnixSocket((client) => client["gui.createSignInLink"]())).url)

let daemonStopped = false
const stopDaemon = async () => {
  if (daemonStopped) return
  daemonStopped = true
  await callOverUnixSocket((client) => client["daemon.shutdown"]())
  await Effect.runPromise(Fiber.await(daemonFiber))
}

beforeAll(async () => {
  const build = Bun.spawnSync(["bunx", "vite", "build", "--logLevel", "error"], { cwd: guiFolder })
  if (build.exitCode !== 0) throw new Error(build.stderr.toString())
  root = await mkdtemp(join(tmpdir(), "agent-os-gui-e2e-"))
  userHome = await mkdtemp(join(tmpdir(), "agent-os-gui-e2e-user-home-"))
  await mkdir(join(userHome, "code", "shop-api", "src"), { recursive: true })
  await mkdir(join(userHome, "code", "notes"), { recursive: true })
  await Promise.all(
    Array.from({ length: 130 }, (_, index) =>
      mkdir(join(userHome, "many", `folder-${String(index).padStart(3, "0")}`), {
        recursive: true,
      }),
    ),
  )
  await mkdir(join(userHome, "code", "shop-web"), { recursive: true })
  for (const repository of ["shop-api", "shop-web"]) {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: join(userHome, "code", repository) })
  }
  await Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        yield* Schema.decodeEffect(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
    }).pipe(Effect.provide(DeviceGuardLive.pipe(Layer.provide(env())))),
  )
  await Effect.runPromise(seedHomeRequirements())
  const builtGuiFiles = ConfigProvider.fromEnvRecord({
    AGENT_OS_GUI_FILES: join(guiFolder, "dist"),
  })
  daemonFiber = Effect.runFork(
    serveDaemon.pipe(Effect.provide(Layer.mergeAll(env(), ConfigProvider.layer(builtGuiFiles)))),
  )
  for (let i = 0; i < 100 && !(await Effect.runPromise(socketAnswers(socket()))); i++) {
    await Bun.sleep(20)
  }
  browser = await chromium.launch()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await stopDaemon()
  await rm(root, { recursive: true, force: true })
  await rm(userHome, { recursive: true, force: true })
})

const waitUntil = async (isTrue: () => boolean) => {
  while (!isTrue()) await Bun.sleep(10)
}

const mainNavigation = (page: Page) => page.getByRole("navigation", { name: "Main" })

/** The tab of the open project's page that shows `tab`, once it is the open tab. */
const openProjectTabLink = (page: Page, tab: string) =>
  page.locator('nav[aria-label="Project"] a[data-active]', { hasText: tab })

/** Opens one tab of the project whose page is open. */
const openTabOfOpenProject = async (page: Page, tab: string) => {
  await page.getByRole("navigation", { name: "Project" }).getByRole("link", { name: tab }).click()
  await openProjectTabLink(page, tab).waitFor()
}

/** Opens the seeded project's page from the sidebar, then one of its tabs. */
const openProjectTab = async (page: Page, tab: string) => {
  await mainNavigation(page).getByRole("link", { name: "shop-api" }).click()
  await page.getByRole("heading", { name: "shop-api", level: 1 }).waitFor()
  await openTabOfOpenProject(page, tab)
}

/** The user was in another window, such as a terminal. */
const comeBackToTheWindow = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new Event("focus"))
  })

/** More rows than a window of the tests and the extra rows around it hold. */
const MORE_ROWS_THAN_THE_WINDOW = 60

const scrollPageToEnd = (page: Page) =>
  page.locator("main").evaluate((main) => {
    for (let above = main.parentElement; above !== null; above = above.parentElement) {
      above.scrollTop = above.scrollHeight
    }
    main.scrollTop = main.scrollHeight
  })

/** Counts each time `text` comes on the page or goes from it. */
const watchWhetherPageShows = (page: Page, text: string) =>
  page.evaluate((watched) => {
    let isShown = false
    Object.assign(window, { showChanges: 0 })
    new MutationObserver(() => {
      const isShownNow = document.body.textContent?.includes(watched) ?? false
      if (isShownNow === isShown) return
      isShown = isShownNow
      Object.assign(window, { showChanges: Reflect.get(window, "showChanges") + 1 })
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  }, text)

const timesPageStartedOrStoppedShowing = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "showChanges") as number)

/** Opens the box for a new requirement, on the Requirements tab of the seeded project. */
const openNewRequirementBox = async (page: Page) => {
  await openProjectTab(page, "Requirements")
  await page.getByRole("button", { name: "New requirement" }).click()
  return page.getByRole("textbox", { name: "Say what you want built" })
}

/** The agent `fake`: it refines a draft, and it plans slowly enough to watch. */
const addRefiningAgent = () =>
  callOverUnixSocket((client) =>
    client["agent.add"]({
      name: AgentName.make("fake"),
      launch: { _tag: "Acp", command: process.execPath, args: [fakeAcpAgent, "refine", "slow"] },
    }),
  )

const projectTabUrl = (page: Page, tab: string) =>
  new URL(`/projects/${SEEDED_PROJECT}/${tab}`, page.url()).href

describe("the GUI in a browser", () => {
  test("a sign-in link opens the first project's Home, then the code leaves the address", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTabLink(page, "Home").waitFor()
    expect(new URL(page.url()).pathname).toBe(`/projects/${SEEDED_PROJECT}/home`)
    expect(await mainNavigation(page).getByRole("link", { name: "Home" }).count()).toBe(0)
    await page.getByRole("img", { name: "Agent OS running" }).waitFor()
    expect(new URL(page.url()).hash).toBe("")
    await openProjectTab(page, "Tasks")
    await page.reload()
    await page.getByRole("img", { name: "Agent OS running" }).waitFor()
    await page.close()
  }, 30_000)

  test("a project's Home shows a card for what needs you; the card opens the panel, where the answer goes; an answer that was not sent is back in its box", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await page.getByRole("heading", { name: HOME_GREETING }).waitFor()
    const needsYou = page.getByRole("navigation", { name: "Needs you" })
    const questionCard = needsYou.getByRole("link", { name: /Export tasks as CSV/ })
    await questionCard.getByText("Waits for your answer").waitFor()
    expect(await needsYou.getByRole("link", { name: /Rate-limit the public API/ }).count()).toBe(0)
    await questionCard.click()
    const panel = page.getByRole("dialog", { name: "Export tasks as CSV" })
    await panel.getByText("If the export fails half-way, should the partial file stay?").waitFor()
    const answerBox = panel.getByRole("textbox", { name: "Your answer" })
    await answerBox.fill("Delete it, and show the error.")
    daemonRequests.holdRequestsTo("discussion.answer")
    await panel.getByRole("button", { name: "Answer" }).click()
    await answerBox.waitFor({ state: "detached" })
    await daemonRequests.waitForHeldRequests(1)
    await panel.getByRole("button", { name: "Close" }).click()
    await panel.waitFor({ state: "detached" })
    daemonRequests.failHeldRequests("The disk is full.")
    await page.getByText("The agent did not get your answer").waitFor()
    await questionCard.click()
    expect(await answerBox.inputValue()).toBe("Delete it, and show the error.")
    await panel.getByRole("button", { name: "Answer" }).click()
    await panel.getByRole("heading", { name: "Questions for you" }).waitFor({ state: "detached" })
    await panel.getByRole("button", { name: "Close" }).click()
    await page.getByRole("heading", { name: HOME_GREETING }).waitFor()
    await page.getByRole("navigation", { name: "Needs you" }).waitFor({ state: "detached" })
    await page.close()
  }, 30_000)

  test("an agent that is not signed in: the chat signs in, and the message is there to send again", async () => {
    const claude = AgentName.make("claude")
    const args = [fakeAcpAgent, "sign-in-by-command", join(root, "claude-login")]
    await callOverUnixSocket((client) =>
      client["agent.add"]({
        name: claude,
        launch: { _tag: "Acp", command: process.execPath, args },
      }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await (await openNewRequirementBox(page)).fill("Add a dark theme")
    await page.keyboard.press("Enter")
    const panel = page.getByRole("dialog", { name: "Add a dark theme" })
    await panel.getByText("Claude Code is not signed in.").waitFor()
    await panel.getByRole("button", { name: "Sign in" }).click()
    await panel.getByText("Claude Code is signed in. Send your message again.").waitFor()
    await panel.getByRole("button", { name: "Send" }).click()
    await panel.getByText("Password or magic link?").waitFor()
    await page.close()
    await callOverUnixSocket((client) => client["agent.remove"]({ name: claude }))
  }, 30_000)

  test("a sign-in that the user left opens its page again, also from a second refused message", async () => {
    const claude = AgentName.make("claude")
    const loginFile = join(root, "claude-login-of-a-slow-user")
    const args = [fakeAcpAgent, "sign-in-by-command", loginFile, "waits"]
    await callOverUnixSocket((client) =>
      client["agent.add"]({
        name: claude,
        launch: { _tag: "Acp", command: process.execPath, args },
      }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await (await openNewRequirementBox(page)).fill("Add a light theme")
    await page.keyboard.press("Enter")
    const panel = page.getByRole("dialog", { name: "Add a light theme" })
    const signInPageIsOpen = panel.getByText("Sign in on the page that opened in your browser.")
    await panel.getByRole("button", { name: "Sign in" }).click()
    await signInPageIsOpen.waitFor()
    await panel.getByRole("button", { name: "Send" }).click()
    await panel.getByRole("button", { name: "Sign in" }).click()
    await signInPageIsOpen.waitFor()
    await panel.getByRole("button", { name: "Open the page again" }).dblclick()
    await signInPageIsOpen.waitFor()
    await Bun.write(loginFile, "")
    await panel.getByText("Claude Code is signed in. Send your message again.").waitFor()
    await page.close()
    await callOverUnixSocket((client) => client["agent.remove"]({ name: claude }))
  }, 30_000)

  test("an agent that refuses the message but cannot sign in from here: the chat shows the terminal command", async () => {
    const claude = AgentName.make("claude")
    await callOverUnixSocket((client) =>
      client["agent.add"]({
        name: claude,
        launch: {
          _tag: "Acp",
          command: process.execPath,
          args: [fakeAcpAgent, "auth-at-prompt"],
        },
      }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await (await openNewRequirementBox(page)).fill("Add a blue theme")
    await page.keyboard.press("Enter")
    const panel = page.getByRole("dialog", { name: "Add a blue theme" })
    await panel.getByRole("button", { name: "Sign in" }).click()
    await panel.getByText("The sign-in did not work").waitFor()
    await panel.getByText("claude auth login").waitFor()
    await page.close()
    await callOverUnixSocket((client) => client["agent.remove"]({ name: claude }))
  }, 30_000)

  test("a plan that fails says why and what to do next, also after the panel closes", async () => {
    await Effect.runPromise(seedLockedRequirement())
    const broken = AgentName.make("broken")
    await callOverUnixSocket((client) =>
      client["agent.add"]({
        name: broken,
        launch: {
          _tag: "Acp",
          command: process.execPath,
          args: [fakeAcpAgent, "error-at-prompt"],
        },
      }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    const requirementRow = page.getByRole("link", { name: /Print a receipt/ })
    await requirementRow.click()
    const panel = page.getByRole("dialog", { name: "Print a receipt" })
    await panel.getByRole("button", { name: "Plan the tasks" }).click()
    await panel.getByText("The agent stopped before the plan was ready.").waitFor()
    await panel.getByText(/the model is not available/).waitFor()
    await panel.getByRole("button", { name: "Close" }).click()
    await page.getByText("Planning failed", { exact: true }).waitFor()
    await callOverUnixSocket((client) => client["agent.remove"]({ name: broken }))
    await requirementRow.click()
    await panel.getByRole("button", { name: "Plan again" }).click()
    await panel.getByText("No agent is added.").waitFor()
    await panel.getByRole("link", { name: "Add an agent in Settings" }).waitFor()
    await page.goto(new URL("/usage", page.url()).href)
    await showUsageView(page, "Limits")
    await page.getByText("No agent yet").waitFor()
    await page.close()
    await callOverUnixSocket((client) =>
      client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement: LOCKED_REQUIREMENT }),
    )
  }, 30_000)

  test("a new requirement opens its panel; the chat streams; Lock and plan plans it; at Careful the user approves the plan", async () => {
    await addRefiningAgent()
    await callOverUnixSocket((client) =>
      client["permission.setAutonomy"]({ project: SEEDED_PROJECT, autonomy: "Careful" }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    const newRequirementBox = await openNewRequirementBox(page)
    const effortOfTheNewRequirement = page.getByRole("combobox", {
      name: "Highest reasoning effort of fake for this requirement",
    })
    await effortOfTheNewRequirement.click()
    await page.getByRole("option", { name: "No limit" }).click()
    await page.keyboard.press("Escape")
    await newRequirementBox.waitFor({ state: "detached" })
    await openTabOfOpenProject(page, "Home")
    await openTabOfOpenProject(page, "Requirements")
    await page.getByRole("button", { name: "New requirement" }).click()
    await effortOfTheNewRequirement.getByText("No limit").waitFor()
    await newRequirementBox.fill("Log in by email")
    await page.keyboard.press("Enter")
    const panel = page.getByRole("dialog", { name: "Log in by email" })
    await panel.getByText("Password or magic link?").waitFor()
    await panel
      .getByRole("combobox", { name: "Highest reasoning effort of fake for this requirement" })
      .getByText("No limit")
      .waitFor()
    await panel.getByRole("textbox", { name: "Reply" }).fill("Magic link")
    await page.mouse.click(5, 5)
    await page.keyboard.press("Enter")
    await panel.getByText("fake is writing").waitFor()
    await Bun.sleep(300)
    expect(await panel.getByText("Magic link", { exact: true }).count()).toBe(1)
    await panel.getByText("Clear. I wrote the requirement.").waitFor()
    expect(await panel.getByText("Magic link", { exact: true }).count()).toBe(1)
    await panel.getByText("Users log in with an email magic link").waitFor()
    await panel.getByRole("button", { name: "Lock and plan" }).click()
    await panel.getByText("fake plans the tasks").waitFor()
    await panel.getByRole("button", { name: "Close" }).click()
    await openTabOfOpenProject(page, "Home")
    const planCard = page
      .getByRole("navigation", { name: "Needs you" })
      .getByRole("link", { name: /Log in by email/ })
    await planCard.getByText("The plan waits for your approval").waitFor()
    await planCard.click()
    expect(await panel.getByRole("button", { name: /^Plan/ }).count()).toBe(0)
    await panel.getByText("Plan waits for you", { exact: true }).waitFor()
    await panel.getByRole("link", { name: "See the tasks" }).waitFor()
    await panel.getByRole("button", { name: "Approve plan" }).click()
    await panel.getByText("Planned", { exact: true }).waitFor()
    await panel.getByText("2 tasks planned", { exact: true }).waitFor()
    await panel.getByText("Work is paused.").waitFor()
    await panel.getByRole("button", { name: "Close" }).click()
    // The chat of the project told about the pause, with what fixes it.
    await page.getByText("Work is paused. TASK-1 met an error: no forge is connected").waitFor()
    await page.getByRole("link", { name: "Connect a forge" }).waitFor()
    // The same error pauses the work again: only the newest message keeps a button.
    await page.getByRole("button", { name: "Resume" }).click()
    const toldPauses = page.getByText("Work is paused. TASK-1 met an error: no forge is connected")
    await toldPauses.nth(1).waitFor()
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll("button")].filter(
          (button) => button.textContent?.trim() === "Resume",
        ).length === 1,
    )
    await page.close()
  }, 30_000)

  test("the chat of a project answers, and a wish for a change opens its draft, which starts its own chat", async () => {
    // The chat uses the default agent. It keeps the name of the one before: Usage shows money only
    // while each agent that gave a cost is still there.
    await removeAgent("fake")
    await addFakeAgentAs("fake", "chat", "slow")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "blog" }).click()
    await page.getByRole("heading", { name: HOME_GREETING }).waitFor()
    const box = page.getByRole("textbox", { name: "Message" })
    const effortOfTheChat = page.getByRole("combobox", {
      name: "Highest reasoning effort of fake for the chat",
    })
    await effortOfTheChat.click()
    await page.getByRole("option", { name: "No limit" }).click()
    await openTabOfOpenProject(page, "Requirements")
    await openTabOfOpenProject(page, "Home")
    await effortOfTheChat.getByText("No limit").waitFor()
    await watchWhetherPageShows(page, "Nothing is running now.")
    await box.fill("Where are we?")
    await page.keyboard.press("Enter")
    await page.getByText("Nothing is running now.").waitFor()
    // The loaded chat holds the reply: nothing on the page is new any more.
    await page.locator("main .arrival-motion").first().waitFor({ state: "detached" })
    expect(await page.getByText("Where are we?", { exact: true }).count()).toBe(1)
    await box.fill("please add a dark mode")
    await page.keyboard.press("Enter")
    const panel = page.getByRole("dialog", { name: "Add a dark mode" })
    await panel.getByText("Password or magic link?").waitFor()
    await panel.getByRole("button", { name: "Close" }).click()
    const startedDraft = page.getByRole("link", { name: /REQ-1 Add a dark mode/ })
    await startedDraft.waitFor()
    await page.getByText("I started a draft.").waitFor()
    // The reply showed once: it did not go away while the loaded chat caught up.
    expect(await timesPageStartedOrStoppedShowing(page)).toBe(1)
    await box.fill("half written message")
    await startedDraft.click()
    await panel.getByRole("button", { name: "Close" }).click()
    await panel.waitFor({ state: "detached" })
    expect(await box.inputValue()).toBe("half written message")
    // A reply that ends while another panel is open leaves the user there.
    await box.fill("please add a light mode")
    await page.keyboard.press("Enter")
    await startedDraft.click()
    await panel.waitFor()
    const addressOfTheOpenPanel = page.url()
    await page.getByRole("link", { name: /REQ-2 / }).waitFor({ state: "attached" })
    await page.locator('button[aria-label="Stop the reply"]').waitFor({ state: "detached" })
    await Bun.sleep(500)
    expect(page.url()).toBe(addressOfTheOpenPanel)
    await panel.getByRole("button", { name: "Close" }).click()
    await box.fill("run one agent at a time")
    await page.keyboard.press("Enter")
    const card = page.getByRole("article", { name: "Proposed change" })
    await card.getByText('Change "Agents at once" from 2 to 1.').waitFor()
    const otherTab = await browser.newPage()
    await otherTab.goto(await newSignInLink())
    await mainNavigation(otherTab).getByRole("link", { name: "blog" }).click()
    const sameCard = otherTab.getByRole("article", { name: "Proposed change" })
    await sameCard.getByRole("button", { name: "Change the setting" }).waitFor()
    await card.getByRole("button", { name: "Change the setting" }).click()
    await card.getByText("Done").waitFor()
    await sameCard.getByText("Done").waitFor({ timeout: 5_000 })
    await otherTab.close()
    await page.close()
    await callOverUnixSocket((client) =>
      client["settings.set"]({ key: "execution.parallel", value: "2" }),
    )
    // The tests after this one expect no requirement in this project.
    await callOverUnixSocket((client) =>
      Effect.gen(function* () {
        const project = PROJECT_WITHOUT_REQUIREMENT
        for (const { id } of yield* client["requirement.list"]({ project })) {
          yield* client["requirement.discardDraft"]({ project, requirement: id })
        }
      }),
    )
    await removeAgent("fake")
    await addRefiningAgent()
  }, 30_000)

  test("a page whose data is late shows its tabs, no loading look, and then a line at the top", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "shop-api" }).waitFor()
    for (const lateRpc of ["project.list", "requirement.planningProgress"]) {
      daemonRequests.holdRequestsTo(lateRpc)
      await page.goto(projectTabUrl(page, "requirements"))
      await page
        .getByRole("navigation", { name: "Project" })
        .getByRole("link", { name: "Requirements" })
        .waitFor()
      const line = page.locator("main .late-line").first()
      expect(await line.isVisible()).toBe(false)
      expect(await page.locator("body").innerText()).not.toMatch(/loading/i)
      expect(await page.locator(".animate-pulse").count()).toBe(0)
      await line.evaluate((lateLine) =>
        lateLine
          .getAnimations()
          .find(
            (motion) => motion instanceof CSSAnimation && motion.animationName === "stay-hidden",
          )
          ?.finish(),
      )
      expect(await line.isVisible()).toBe(true)
      const lineBox = await line.boundingBox()
      expect(lineBox).toMatchObject({ x: 0, y: 0, height: 2 })
      daemonRequests.sendHeldRequests()
      await page.getByRole("link", { name: /Rate-limit the public API/ }).waitFor()
      expect(await page.locator(".late-line").count()).toBe(0)
    }
    await page.close()
  }, 30_000)

  test("the rows of the one list touch each other, as in a group", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    const rows = page.locator('main a[href*="/requirements/"]')
    await rows.nth(1).waitFor()
    const first = await rows.nth(0).boundingBox()
    const second = await rows.nth(1).boundingBox()
    if (first === null || second === null) throw new Error("The rows are not on the page.")
    expect(second.y - (first.y + first.height)).toBeLessThan(4)
    await page.close()
  }, 30_000)

  test("a project's Requirements tab shows one list, and groups it by what happens next when asked", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("link", { name: /Log in by email/ }).waitFor()
    expect(await page.getByRole("region", { name: "ON TRACK" }).count()).toBe(0)
    await page.getByRole("switch", { name: "Group by status" }).click()
    await page
      .getByRole("region", { name: "ON TRACK" })
      .getByRole("link", { name: /Log in by email/ })
      .waitFor()
    await page
      .getByRole("region", { name: "DRAFT" })
      .getByRole("link", { name: /Rate-limit the public API/ })
      .waitFor()
    await page.getByRole("button", { name: "New requirement" }).click()
    await page.getByRole("textbox", { name: "Say what you want built" }).waitFor()
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Say what you want built",
    )
    await page.getByRole("button", { name: "Close" }).click()
    await page.goto(
      new URL(`/projects/${PROJECT_WITHOUT_REQUIREMENT}/requirements`, page.url()).href,
    )
    await page.getByText("No requirement yet").waitFor()
    expect(await page.getByRole("switch", { name: "Group by status" }).count()).toBe(0)
    await page.close()
  }, 30_000)

  test("a project's Tasks tab lists the planned tasks and says why the project is paused; they group by status on request", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    await page.getByText("Add the login API", { exact: true }).waitFor()
    await page.getByText(/^Starts after TASK-\d+$/).waitFor()
    await page.getByText("Add the login form").waitFor()
    const pausedNotice = page.getByRole("region", { name: "shop-api is paused" })
    await pausedNotice.getByText("An error: no forge is connected").waitFor()
    await pausedNotice.getByRole("link", { name: "Connect a forge" }).waitFor()
    await pausedNotice.getByRole("button", { name: "Resume" }).waitFor()
    const plannedGroup = page.getByRole("region", { name: "Planned" })
    expect(await plannedGroup.count()).toBe(0)
    await page.getByRole("switch", { name: "Group by status" }).click()
    await plannedGroup.getByText("Add the login form").waitFor()
    await page.close()
  }, 30_000)

  test("Tasks says why merged code is not in the folder; the notice goes when the user comes back and it is there", async () => {
    const page = await browser.newPage()
    const mergedCode: FakeMergedCode = {
      status: {
        _tag: "AnotherBranchIsOpen",
        missingCommitCount: 1,
        baseBranch: "main",
        openBranch: "idea",
      },
      forgeHangs: false,
    }
    await answerMergedCodeRequests(page, mergedCode)
    await page.goto(await newSignInLink())
    await page.goto(projectTabUrl(page, "tasks"))
    await page.getByText("1 merged change is not in your folder yet.").waitFor()
    await page.getByText("git switch main").waitFor()

    mergedCode.status = {
      _tag: "GitDidNotMoveFolder",
      missingCommitCount: 2,
      reason: "README.md is in the way.",
    }
    await comeBackToTheWindow(page)
    await page.getByText("2 merged changes are not in your folder yet.").waitFor()
    await page.getByText("README.md is in the way.").waitFor()

    mergedCode.status = { _tag: "InFolder" }
    await comeBackToTheWindow(page)
    await page.getByText("README.md is in the way.").waitFor({ state: "detached" })

    const pausedNotice = page.getByRole("region", { name: "shop-api is paused" })
    mergedCode.forgeHangs = true
    await page.reload()
    await pausedNotice.getByText(/no forge is connected/).waitFor()
    await callOverUnixSocket((client) => client["scheduler.pause"]({ project: SEEDED_PROJECT }))
    await pausedNotice.getByText("You paused it.").waitFor()
    await callOverUnixSocket((client) => client["scheduler.resume"]({ project: SEEDED_PROJECT }))
    await pausedNotice.getByText(/no forge is connected/).waitFor()
    await page.close()
  }, 30_000)

  test("a task row opens its requirement's graph with the task's detail", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    await page.getByRole("link", { name: /Add the login form/ }).click()
    await page.getByRole("heading", { name: "Log in by email" }).waitFor()
    await page.getByRole("link", { name: /Add the login API/ }).waitFor()
    const detail = page.getByRole("complementary", { name: "Task" })
    await detail.getByRole("heading", { name: "Add the login form" }).waitFor()
    await detail.getByText(/It waits for TASK-\d+ to merge\./).waitFor()
    expect(await detail.getByRole("region", { name: /What the agent d/ }).count()).toBe(0)
    await detail.getByRole("link", { name: /^TASK-\d+$/ }).click()
    await detail.getByRole("heading", { name: "Add the login API" }).waitFor()
    await page.getByRole("link", { name: /Add the login form/ }).click()
    await detail.getByRole("heading", { name: "Add the login form" }).waitFor()
    await page.close()
  }, 30_000)

  test("the graph zooms, moves and keeps a card where the user put it", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    await page.getByRole("link", { name: /Add the login form/ }).click()
    const graph = page.getByRole("region", { name: "Task graph" })
    const card = graph.getByRole("link", { name: /Add the login form/ })
    await card.waitFor()
    const placeOfCard = async () => {
      const box = await card.boundingBox()
      if (box === null) throw new Error("the card is not on the screen")
      return box
    }
    const opened = await placeOfCard()

    await page.getByRole("button", { name: "Zoom in" }).click()
    await page.getByRole("button", { name: "125%" }).click()
    await page.getByRole("button", { name: "100%" }).waitFor()

    const before = await placeOfCard()
    const fadedCards = graph.locator("a.opacity-40")
    await graph.focus()
    await page.keyboard.press("Tab")
    await page.mouse.move(before.x + 20, before.y + 20)
    await page.mouse.move(before.x - 200, before.y - 200)
    expect(await graph.locator("path.stroke-zinc-900").count()).toBeGreaterThan(0)
    await page.mouse.move(before.x + 20, before.y + 20)
    await page.mouse.down()
    await page.mouse.move(before.x + 180, before.y + 100, { steps: 5 })
    expect(await graph.locator("path.stroke-zinc-900").count()).toBeGreaterThan(0)
    expect(await fadedCards.count()).toBe(0)
    await page.mouse.up()
    await graph.focus()
    await page.mouse.move(before.x - 200, before.y - 200)
    expect(await graph.locator("path.stroke-zinc-900").count()).toBe(0)
    const moved = await placeOfCard()
    expect(Math.round(moved.x - before.x)).toBe(160)
    expect(Math.round(moved.y - before.y)).toBe(80)

    await page.reload()
    await card.waitFor()
    await page.getByRole("button", { name: "Reset layout" }).click()
    await page.getByRole("button", { name: "Fit to screen" }).click()
    expect(Math.round((await placeOfCard()).x)).toBe(Math.round(opened.x))

    const fitted = await placeOfCard()
    await page.mouse.move(fitted.x - 40, fitted.y - 40)
    await page.mouse.down()
    await page.mouse.move(fitted.x + 60, fitted.y - 40, { steps: 5 })
    await page.mouse.up()
    expect(Math.round((await placeOfCard()).x - fitted.x)).toBe(100)

    const panned = await placeOfCard()
    const canvas = await graph.boundingBox()
    if (canvas === null) throw new Error("the graph is not on the screen")
    await page.mouse.move(canvas.x + 2, canvas.y + 100)
    await page.mouse.down()
    await page.mouse.move(canvas.x - 1, canvas.y + 100)
    await page.mouse.up()
    await page.mouse.move(canvas.x + 300, canvas.y + 300, { steps: 5 })
    expect((await placeOfCard()).x).toBe(panned.x)

    await card.click()
    await page
      .getByRole("complementary", { name: "Task" })
      .getByRole("heading", { name: "Add the login form" })
      .waitFor()
    await page.close()
  }, 30_000)

  test("the graph opens after its layout code failed to load when the app was idle", async () => {
    const page = await browser.newPage()
    const failedLoad = page.waitForEvent("requestfailed", (request) =>
      request.url().includes("elk.bundled"),
    )
    await page.route(/elk\.bundled.*\.js$/, (route) => route.abort(), { times: 1 })
    await page.goto(await newSignInLink())
    await failedLoad
    await openProjectTab(page, "Tasks")
    await page.getByRole("link", { name: /Add the login form/ }).click()
    await page.getByRole("heading", { name: "Log in by email" }).waitFor()
    await page.close()
  }, 30_000)

  test("the requirement's number in a task row and on the graph opens the requirement", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    const requirementNumber = page.getByRole("link", { name: /^REQ-\d+$/ })
    const panel = page.getByRole("dialog", { name: "Log in by email" })
    await requirementNumber.first().click()
    await panel.getByText(/^REQ-\d+$/).waitFor()
    await panel.getByRole("link", { name: "See the tasks" }).click()
    await page.getByRole("heading", { name: "Log in by email" }).waitFor()
    await requirementNumber.click()
    await panel.waitFor()
    await page.close()
  }, 30_000)

  test("the task's detail goes to the next and the previous task, and a folded card stays folded", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    await page.getByRole("link", { name: /Stopped Add the login API/ }).click()
    const detail = page.getByRole("complementary", { name: "Task" })
    const previousTask = detail.getByRole("button", { name: "Previous task" })
    const nextTask = detail.getByRole("button", { name: "Next task" })
    await detail.getByText("1 of 2").waitFor()
    expect(await previousTask.isDisabled()).toBe(true)
    await detail.getByRole("button", { name: "Why it is here" }).click()
    await nextTask.click()
    await detail.getByRole("heading", { name: "Add the login form" }).waitFor()
    await detail.getByText("2 of 2").waitFor()
    expect(await nextTask.isDisabled()).toBe(true)
    const reasonToWait = detail.getByText(/It waits for TASK-\d+ to merge\./)
    await reasonToWait.waitFor({ state: "detached" })
    await detail.getByRole("button", { name: "Why it is here" }).click()
    await reasonToWait.waitFor()
    await previousTask.click()
    await detail.getByRole("heading", { name: "Add the login API" }).waitFor()
    await page.close()
  }, 30_000)

  test("the project's name and tabs stay in place while its tab scrolls, and no tab moves when another opens", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 300 } })
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Permissions")
    await page.getByRole("radio", { name: /Careful/ }).waitFor()
    const tabs = page.getByRole("navigation", { name: "Project" })
    const placeOfActivityTab = () => tabs.getByRole("link", { name: "Activity" }).boundingBox()
    const placeBefore = await placeOfActivityTab()
    await page.mouse.move(800, 240)
    await page.mouse.wheel(0, 2000)
    await page.waitForFunction(
      () => (document.querySelector("main")?.parentElement?.scrollTop ?? 0) > 0,
    )
    expect(await placeOfActivityTab()).toEqual(placeBefore)
    await openTabOfOpenProject(page, "Requirements")
    expect(await placeOfActivityTab()).toEqual(placeBefore)
    await page.close()
  }, 30_000)

  test("a project's Permissions tab shows the project's level and changes it", async () => {
    await callOverUnixSocket((client) =>
      client["permission.setAutonomy"]({ project: SEEDED_PROJECT, autonomy: "Careful" }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Permissions")
    const careful = page.getByRole("radio", { name: /Careful/ })
    const handsOff = page.getByRole("radio", { name: /Hands-off/ })
    expect(await careful.isChecked()).toBe(true)
    await page.getByText("Hands-off", { exact: true }).click()
    await page.getByRole("radio", { name: /Hands-off/, checked: true }).waitFor()
    expect(await handsOff.isChecked()).toBe(true)
    await page.getByText("No rules yet.", { exact: false }).waitFor()
    await page
      .getByText("At every level, they work only in their own copy of your code.", { exact: false })
      .waitFor()
    await page.close()
  }, 30_000)

  test("a project's Activity tab lists what happened, newest first, in days", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Activity")
    const today = page.getByRole("region", { name: "Today" })
    await today.getByText(/^New requirement REQ-\d+: Export tasks as CSV$/).waitFor()
    await today.getByText(/^The agent asked a question on REQ-\d+ Export tasks as CSV$/).waitFor()
    await today.getByText("Needs you").first().waitFor()
    await today.getByRole("link", { name: /Add the login API was planned/ }).click()
    await page.getByRole("complementary", { name: "Task" }).waitFor()
    await page.close()
  }, 30_000)

  test("Usage shows the tokens and, for an agent without plan limits, the cost; it opens a requirement", async () => {
    await Effect.runPromise(seedAgentRuns())
    await addFakeAgentAs("claude")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Usage" })
      .click()
    const csvExport = page.getByRole("link", { name: /Export tasks as CSV/ })
    await csvExport.getByText("2M tokens").waitFor()
    await page.getByRole("radio", { name: "Cost" }).click()
    await csvExport.getByText("$1.25").waitFor()
    const codex = page
      .getByRole("list", { name: "Agents" })
      .getByRole("listitem")
      .filter({ hasText: "Codex" })
    await codex.getByText("No cost given").waitFor()
    await page
      .getByRole("figure", { name: "Each day" })
      .getByRole("img", { name: /Requirement chats \$/ })
      .waitFor()
    await page
      .getByRole("radiogroup", { name: "Show" })
      .getByRole("radio", { name: "Tokens" })
      .click()
    await codex.getByText("2M tokens").waitFor()
    await page.getByRole("radio", { name: "12 months" }).click()
    await page.getByRole("figure", { name: "Each month" }).waitFor()
    await csvExport.click()
    const panel = page.getByRole("dialog")
    await panel.getByText("2M tokens used").hover()
    const parts = page.getByRole("tooltip")
    await parts.getByText("Requirement chats").waitFor()
    await parts.getByText("Planning").waitFor()
    await parts.getByText("40K tokens").waitFor()
    await page.goto(projectTabUrl(page, "requirements"))
    await page.getByRole("link", { name: /Export tasks as CSV.*2M tokens/ }).waitFor()
    await page.close()
    await removeAgent("claude")
  }, 30_000)

  test("Usage shows how much of a plan is used, and no cost beside it", async () => {
    await Effect.runPromise(seedAgentRuns())
    await addFakeAgentAs("claude", "limits")
    await addFakeAgentAs("codex")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    await showUsageView(page, "Limits")
    const claude = page.getByRole("region", { name: "Claude Code" })
    await claude.getByText("58%").waitFor()
    const weekly = claude.getByRole("progressbar", { name: "Weekly limit" })
    expect(await weekly.getAttribute("aria-valuenow")).toBe("14")
    await claude.getByText(/^Resets in /).waitFor()
    const codex = page.getByRole("region", { name: "Codex" })
    await codex.getByText("No plan limits given.", { exact: false }).waitFor()
    const nextPage = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(nextPage)
    daemonRequests.holdRequestsTo("agent.planLimits")
    await nextPage.goto(await newSignInLink())
    await mainNavigation(nextPage).getByRole("link", { name: "Usage" }).click()
    await showUsageView(nextPage, "Limits")
    // The daemon saved the last answer, so it shows while the agent starts.
    const savedClaude = nextPage.getByRole("region", { name: "Claude Code" })
    await savedClaude.getByText("58%").waitFor()
    await savedClaude.getByText(/^As they were /).waitFor()
    daemonRequests.sendHeldRequests()
    await savedClaude.getByText(/^As they were /).waitFor({ state: "detached" })
    await nextPage.close()
    expect(await page.getByRole("figure").count()).toBe(0)
    await showUsageView(page, "Tokens")
    await page.getByRole("figure", { name: "Each day" }).waitFor()
    expect(await page.getByRole("radio", { name: "Cost" }).count()).toBe(0)
    expect(await page.getByText("$").count()).toBe(0)
    await page.close()
    await removeAgent("claude")
    await removeAgent("codex")
  }, 30_000)

  test("the chart of the Usage page names each day once", async () => {
    await Effect.runPromise(seedAgentRuns())
    const page = await browser.newPage()
    await page.addInitScript(() => {
      const nameDate = Date.prototype.toLocaleDateString
      const counted = window as unknown as { namedDates: number }
      counted.namedDates = 0
      Date.prototype.toLocaleDateString = function (this: Date, ...args: []) {
        counted.namedDates++
        return nameDate.apply(this, args)
      }
    })
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    await page.getByRole("figure", { name: "Each day" }).waitFor()
    const namedDates = await page.evaluate(
      () => (window as unknown as { namedDates: number }).namedDates,
    )
    expect(namedDates).toBeLessThan(200)
    await page.close()
  }, 30_000)

  test("Usage with only tokens does not speak of a cost", async () => {
    await Effect.runPromise(seedAgentRuns())
    changeAgentRuns("DELETE FROM agent_runs WHERE agent <> 'codex'")
    await addFakeAgentAs("codex", "limits")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    await showUsageView(page, "Limits")
    await page.getByRole("region", { name: "Codex" }).getByText("58%").waitFor()
    await showUsageView(page, "Tokens")
    await page.getByRole("figure", { name: "Each day" }).waitFor()
    expect(await page.getByText("not in the cost").count()).toBe(0)
    await page.close()
    await removeAgent("codex")
  }, 30_000)

  test("Usage hides the cost when an agent gives its plan limits later", async () => {
    await Effect.runPromise(seedAgentRuns())
    await addFakeAgentAs("claude")
    const page = await browser.newPage()
    await page.clock.install()
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    const cost = page.getByRole("radio", { name: "Cost" })
    await cost.waitFor()
    await removeAgent("claude")
    await addFakeAgentAs("claude", "limits")
    const untilTheNextRefresh = 5 * 60_000 + 1000
    await page.clock.fastForward(untilTheNextRefresh)
    await showUsageView(page, "Limits")
    await page.getByText("58%").waitFor()
    await showUsageView(page, "Tokens")
    await cost.waitFor({ state: "detached" })
    await page.close()
    await removeAgent("claude")
  }, 30_000)

  test("Usage says that an agent is not signed in, and opens Setup for the sign-in", async () => {
    await addFakeAgentAs("claude", "auth")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    await showUsageView(page, "Limits")
    const claude = page.getByRole("region", { name: "Claude Code" })
    await claude.getByText("Not signed in.").waitFor()
    await claude.getByRole("link", { name: "Sign in" }).click()
    await page.waitForURL("**/setup")
    await page.close()
    await removeAgent("claude")
  }, 30_000)

  test("an open tip on the tokens stays open when the amounts load again", async () => {
    await Effect.runPromise(seedAgentRuns())
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page.goto(projectTabUrl(page, "requirements"))
    await page.getByRole("link", { name: /Export tasks as CSV/ }).click()
    const amount = page.getByRole("dialog").getByRole("note")
    const amountBefore = await amount.textContent()
    await amount.hover()
    const tip = page.getByRole("tooltip")
    await tip.getByText("Total").waitFor()
    changeAgentRuns("UPDATE agent_runs SET usage = replace(usage, '2000000', '5000000')")
    await callOverUnixSocket((client) => client["scheduler.pause"]({ project: SEEDED_PROJECT }))
    await amount.filter({ hasNotText: amountBefore ?? "" }).waitFor()
    expect(await tip.count()).toBe(1)
    await callOverUnixSocket((client) => client["scheduler.resume"]({ project: SEEDED_PROJECT }))
    await page.close()
  }, 30_000)

  test("the tip on a row's tokens opens on hover, and closes when the pointer or the page leaves", async () => {
    await Effect.runPromise(seedAgentRuns())
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    const row = page.getByRole("link", { name: /Export tasks as CSV/ })
    const tip = page.getByRole("tooltip")
    await row.getByRole("note").hover()
    await tip.getByText("Total").waitFor()
    await page.goBack()
    await row.waitFor({ state: "detached" })
    await tip.getByText("Total").waitFor({ state: "hidden" })
    await openTabOfOpenProject(page, "Requirements")
    await row.getByRole("note").hover()
    await tip.getByText("Total").waitFor()
    await page.getByRole("heading", { name: "shop-api", level: 1 }).hover()
    await tip.waitFor({ state: "hidden" })
    await row.getByRole("note").hover()
    await tip.getByText("Total").waitFor()
    await row.getByRole("note").click()
    await page.getByRole("dialog", { name: "Export tasks as CSV" }).waitFor()
    await tip.getByText("Total").waitFor({ state: "hidden" })
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click()
    await page.close()
  }, 30_000)

  test("the pages still work when the amounts cannot be read", async () => {
    await Effect.runPromise(seedAgentRuns())
    makeAgentRunsUnreadable()
    try {
      const page = await browser.newPage()
      await page.goto(await newSignInLink())
      await page.getByRole("textbox", { name: "Message" }).waitFor()
      const timeForTheAmountsToFail = 300
      await Bun.sleep(timeForTheAmountsToFail)
      await openProjectTab(page, "Requirements")
      await page.getByRole("link", { name: /Rate-limit the public API/ }).waitFor({ timeout: 5000 })
      await openProjectTab(page, "Tasks")
      await page.getByText("Add the login API", { exact: true }).waitFor({ timeout: 5000 })
      await page.close()
    } finally {
      makeAgentRunsReadable()
    }
  }, 30_000)

  test("only the page scrolls; the sidebar stays in place, and a new page starts at its top", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 480 } })
    await page.goto(await newSignInLink())
    const sidebar = page.getByRole("navigation", { name: "Main" })
    await sidebar.getByRole("link", { name: "Settings" }).click()
    await page.getByRole("main").getByRole("region", { name: "Restart and stop" }).waitFor()
    const pageArea = page.locator("main").locator("..")
    await page.mouse.move(800, 240)
    await page.mouse.wheel(0, 2000)
    await page.waitForFunction(
      () => (document.querySelector("main")?.parentElement?.scrollTop ?? 0) > 0,
    )
    expect(await pageArea.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect((await sidebar.boundingBox())?.y).toBe(0)
    await sidebar.getByRole("link", { name: "shop-api" }).click()
    await page.getByRole("heading", { name: "shop-api", level: 1 }).waitFor()
    expect(await pageArea.evaluate((element) => element.scrollTop)).toBe(0)
    await page.close()
  })

  test("the page keeps its bottom space when scrolled to the end", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 480 } })
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click()
    await page.getByRole("main").getByRole("region", { name: "Restart and stop" }).waitFor()
    const spaceUnderTheLastSection = await page.evaluate(() => {
      const main = document.querySelector("main") as HTMLElement
      const pageArea = main.parentElement as HTMLElement
      const content = main.lastElementChild as HTMLElement
      const lastSection = content.lastElementChild as HTMLElement
      pageArea.scrollTop = pageArea.scrollHeight
      return pageArea.getBoundingClientRect().bottom - lastSection.getBoundingClientRect().bottom
    })
    expect(spaceUnderTheLastSection).toBeGreaterThanOrEqual(64)
    await page.close()
  })

  test("How Agent OS works opens from the sidebar with its steps, and closes", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTabLink(page, "Home").waitFor()
    await mainNavigation(page).getByRole("button", { name: "How Agent OS works" }).click()
    const dialog = page.getByRole("dialog", { name: "How Agent OS works" })
    await dialog.getByRole("heading", { name: "5. You answer when asked" }).waitFor()
    await dialog.getByRole("button", { name: "Close" }).click()
    await dialog.waitFor({ state: "hidden" })
    await page.close()
  })

  test("Show logs beside the device name shows every kept line, then new ones, only while the dialog is open", async () => {
    const page = await browser.newPage()
    const sentToTheDaemon: Array<string> = []
    page.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => sentToTheDaemon.push(String(payload))),
    )
    await page.goto(await newSignInLink())
    const showLogs = page.getByRole("button", { name: "Show logs" })
    await showLogs.waitFor()
    expect(sentToTheDaemon.some((sent) => sent.includes("daemon.logs"))).toBe(false)
    await showLogs.click()
    const dialog = page.getByRole("dialog", { name: "Logs" })
    const log = dialog.getByRole("log", { name: "Logs" })
    await log.focus()
    await page.keyboard.press("Home")
    await log.getByText(/^agent-os daemon .* on /).waitFor()
    await page.keyboard.press("End")
    await appendFile(
      join(root, "daemon.log"),
      `${new Date().toISOString()} ERROR   The plan failed\n  StateError: disk full\n`,
    )
    await log.getByText("The plan failed").waitFor()
    await log.getByText("StateError: disk full").waitFor()
    const sentBeforeClose = sentToTheDaemon.length
    await dialog.getByRole("button", { name: "Close" }).click()
    await waitUntil(() =>
      sentToTheDaemon.slice(sentBeforeClose).some((sent) => sent.includes("Interrupt")),
    )
    await page.close()
  }, 30_000)

  test("a long log line ends inside the Logs dialog; wider characters are there with a sideways scroll", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page.getByRole("button", { name: "Show logs" }).click()
    const log = page.getByRole("dialog", { name: "Logs" }).getByRole("log", { name: "Logs" })
    const widthOutsideTheLog = () =>
      log.evaluate((element) => element.scrollWidth - element.clientWidth)
    const addEntry = async (name: string, message: string) => {
      await appendFile(
        join(root, "daemon.log"),
        `${new Date().toISOString()} ERROR   ${message}\n${new Date().toISOString()} INFO    after ${name}\n`,
      )
      await log.getByText(`after ${name}`, { exact: true }).waitFor()
    }
    await addEntry("plain text", "0123456789".repeat(60))
    await addEntry("tabs", "a\tb".repeat(130))
    expect(await widthOutsideTheLog()).toBe(0)
    await addEntry("Japanese", "日".repeat(400))
    expect(await widthOutsideTheLog()).toBeGreaterThan(0)
    const lastCharacterIsReachable = await log.evaluate((element) => {
      element.scrollLeft = element.scrollWidth
      const wideLine = [...element.querySelectorAll("span")].find((span) =>
        span.textContent?.startsWith("日日"),
      )
      const lineEnd = wideLine?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY
      return lineEnd <= element.getBoundingClientRect().left + element.clientWidth + 1
    })
    expect(lastCharacterIsReachable).toBe(true)
    await page.close()
  }, 30_000)

  test("Settings keeps logs for the time the user picks", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click()
    const keepLogsFor = page.getByRole("combobox", { name: "Keep logs for" })
    await keepLogsFor.click()
    expect(await page.getByRole("option").allTextContents()).toEqual([
      "30 minutes",
      "1 hour",
      "1 hour 30 minutes",
      "2 hours 30 minutes",
      "4 hours",
      "6 hours 30 minutes",
      "10 hours 30 minutes",
    ])
    await page.getByRole("option", { name: "4 hours" }).click()
    await page.reload()
    await keepLogsFor.getByText("4 hours").waitFor()
    await page.close()
  }, 30_000)

  test("Settings shows the settings from the start of the app at once, then the ones that changed since", async () => {
    const agentsAtOnce = await callOverUnixSocket((client) => client["settings.get"]({})).then(
      (settings) => settings["execution.parallel"],
    )
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await daemonRequests.waitForAnswersTo("settings.get", 1)
    await callOverUnixSocket((client) =>
      client["settings.set"]({ key: "execution.parallel", value: String(agentsAtOnce + 1) }),
    )
    daemonRequests.holdRequestsTo("settings.get")
    await mainNavigation(page).getByRole("link", { name: "Settings" }).click()
    const shownAgentsAtOnce = page.getByRole("textbox", { name: "Agents at once" })
    await shownAgentsAtOnce.waitFor()
    expect(await shownAgentsAtOnce.inputValue()).toBe(String(agentsAtOnce))
    daemonRequests.sendHeldRequests()
    while ((await shownAgentsAtOnce.inputValue()) !== String(agentsAtOnce + 1)) {
      await page.waitForTimeout(10)
    }
    await page.close()
    await callOverUnixSocket((client) =>
      client["settings.set"]({ key: "execution.parallel", value: String(agentsAtOnce) }),
    )
  }, 30_000)

  test("Settings never shows a value from before the last save, also when the page opens again at once", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await daemonRequests.waitForAnswersTo("settings.get", 1)
    const settingsLink = mainNavigation(page).getByRole("link", { name: "Settings" })
    await settingsLink.click()
    await daemonRequests.waitForAnswersTo("settings.get", 2)
    const agentsAtOnce = page.getByRole("textbox", { name: "Agents at once" })
    const valueBefore = Number(await agentsAtOnce.inputValue())
    daemonRequests.holdRequestsTo("settings.get")
    await page.getByRole("button", { name: "More" }).click()
    await daemonRequests.waitForAnswersTo("settings.set", 1)
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    await agentsAtOnce.waitFor({ state: "detached" })
    await settingsLink.click()
    await page.getByLabel("Loading settings").waitFor({ state: "attached" })
    expect(await agentsAtOnce.count()).toBe(0)
    daemonRequests.sendHeldRequests()
    await agentsAtOnce.waitFor()
    expect(await agentsAtOnce.inputValue()).toBe(String(valueBefore + 1))
    await page.close()
    await callOverUnixSocket((client) =>
      client["settings.set"]({ key: "execution.parallel", value: String(valueBefore) }),
    )
  }, 30_000)

  test("Permissions shows a chosen level at once, also during a save and a reload, and never the old one after it", async () => {
    await chooseLevelOfSeededProject("Careful")
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Permissions")
    const chosenLevel = (name: RegExp) => page.getByRole("radio", { name, checked: true })
    await chosenLevel(/^Careful/).waitFor()
    await daemonRequests.waitForAnswersTo("permission.overview", 1)
    daemonRequests.holdRequestsTo("permission.setAutonomy")
    await page.getByText("Hands-off", { exact: true }).click()
    await daemonRequests.waitForHeldRequests(1)
    await chosenLevel(/^Hands-off/).waitFor()
    daemonRequests.sendHeldRequests()
    daemonRequests.holdRequestsTo("permission.overview")
    await daemonRequests.waitForAnswersTo("permission.setAutonomy", 1)
    await daemonRequests.waitForHeldRequests(1)
    await page.getByRole("radio", { name: /^Balanced/ }).click()
    await chosenLevel(/^Balanced/).waitFor()
    await daemonRequests.waitForAnswersTo("permission.setAutonomy", 2)
    await openTabOfOpenProject(page, "Tasks")
    await chosenLevel(/^(Careful|Balanced|Hands-off)/).waitFor({ state: "detached" })
    await openTabOfOpenProject(page, "Permissions")
    await page.waitForTimeout(100)
    expect(await chosenLevel(/^(Careful|Balanced|Hands-off)/).count()).toBe(0)
    daemonRequests.sendHeldRequests()
    await chosenLevel(/^Balanced/).waitFor()
    await page.close()
    await chooseLevelOfSeededProject("Careful")
  }, 30_000)

  test("a press shows its result before the daemon saved it: a new name, a discarded draft, a paused project", async () => {
    await callOverUnixSocket((client) =>
      client["requirement.add"]({
        project: SEEDED_PROJECT,
        text: "A draft that goes at once" as RequirementText,
      }),
    )
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    daemonRequests.holdRequestsTo("requirement.rename")
    await page.getByRole("button", { name: "Actions of A draft that goes at once" }).click()
    await page.getByRole("menuitem", { name: "Rename" }).click()
    await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Renamed at once")
    await page.keyboard.press("Enter")
    await page.getByRole("link", { name: /Renamed at once/ }).waitFor()
    await daemonRequests.waitForHeldRequests(1)
    daemonRequests.sendHeldRequests()
    daemonRequests.holdRequestsTo("requirement.discardDraft")
    await page.getByRole("link", { name: /Renamed at once/ }).click()
    const panel = page.getByRole("dialog", { name: "Renamed at once" })
    await panel.getByRole("button", { name: "Discard draft" }).click()
    await page
      .getByRole("dialog", { name: "Discard this draft?" })
      .getByRole("button", { name: "Discard draft" })
      .click()
    await panel.waitFor({ state: "detached" })
    await page.getByRole("link", { name: /Renamed at once/ }).waitFor({ state: "detached" })
    await daemonRequests.waitForHeldRequests(1)
    daemonRequests.sendHeldRequests()
    await daemonRequests.waitForAnswersTo("requirement.discardDraft", 1)
    await openTabOfOpenProject(page, "Tasks")
    daemonRequests.holdRequestsTo("scheduler.resume")
    await page.getByRole("button", { name: "Resume" }).click()
    await page.getByRole("button", { name: "Pause project" }).click()
    await page.getByText("You paused it.").waitFor()
    await daemonRequests.waitForHeldRequests(1)
    daemonRequests.sendHeldRequests()
    await daemonRequests.waitForAnswersTo("scheduler.pause", 1)
    expect(await page.getByText("You paused it.").count()).toBe(1)
    await page.close()
  }, 30_000)

  test("a new name that was not saved: a notice says why, also on another tab", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    daemonRequests.holdRequestsTo("requirement.rename")
    await page.getByRole("button", { name: "Actions of Rate-limit the public API" }).click()
    await page.getByRole("menuitem", { name: "Rename" }).click()
    await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("My new name")
    await page.keyboard.press("Enter")
    await page.getByRole("link", { name: /My new name/ }).waitFor()
    await daemonRequests.waitForHeldRequests(1)
    await openTabOfOpenProject(page, "Tasks")
    daemonRequests.failHeldRequests("The disk is full.")
    await page.getByText(/^"My new name" was not saved as the name of REQ-\d+$/).waitFor()
    await page.getByText("The disk is full.").waitFor()
    await openTabOfOpenProject(page, "Requirements")
    await page.getByRole("link", { name: /Rate-limit the public API/ }).waitFor()
    await page.close()
  }, 30_000)

  test("a draft that the daemon did not discard is back in the list, and a notice says why", async () => {
    const draft = await callOverUnixSocket((client) =>
      client["requirement.add"]({
        project: SEEDED_PROJECT,
        text: "A draft that stays" as RequirementText,
      }),
    )
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("button", { name: "Actions of A draft that stays" }).click()
    await page.getByRole("menuitem", { name: "Discard draft" }).click()
    daemonRequests.holdRequestsTo("requirement.discardDraft")
    await page
      .getByRole("dialog", { name: "Discard this draft?" })
      .getByRole("button", { name: "Discard draft" })
      .click()
    await daemonRequests.waitForHeldRequests(1)
    daemonRequests.failHeldRequests("The disk is full.")
    await page.getByText('"A draft that stays" was not discarded').waitFor()
    await page.getByText("The disk is full.").waitFor()
    await page.getByRole("link", { name: /A draft that stays/ }).waitFor()
    await page.close()
    await callOverUnixSocket((client) =>
      client["requirement.discardDraft"]({ project: SEEDED_PROJECT, requirement: draft.id }),
    )
  }, 30_000)

  test("a page that opens while its preload still runs waits for it, and asks nothing twice", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    daemonRequests.holdRequestsTo("requirement.messages")
    const requirementLink = page.getByRole("link", { name: /Rate-limit the public API/ })
    await requirementLink.hover()
    await daemonRequests.waitForHeldRequests(1)
    await requirementLink.click()
    await page.getByRole("dialog").waitFor()
    daemonRequests.sendHeldRequests()
    await page.getByRole("dialog").getByText("Per API key, 600 a minute.").waitFor()
    const messageReads = daemonRequests
      .askedRequests()
      .filter(({ rpc }) => rpc === "requirement.messages")
    expect(messageReads).toHaveLength(1)
    await page.close()
  }, 30_000)

  test("a link asks for its page's data before the press", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("link", { name: /Rate-limit the public API/ }).hover()
    await daemonRequests.waitForAnswersTo("requirement.messages", 1)
    await page.close()
  }, 30_000)

  test("after a change in another project, Home asks only about that project, and the project list once", async () => {
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    const waitUntilNoNewRequest = async () => {
      let seenCount = -1
      while (seenCount !== daemonRequests.askedRequests().length) {
        seenCount = daemonRequests.askedRequests().length
        await page.waitForTimeout(300)
      }
    }
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await waitUntilNoNewRequest()
    const askedBefore = daemonRequests.askedRequests().length
    await callOverUnixSocket((client) =>
      client["permission.setAutonomy"]({
        project: PROJECT_WITHOUT_REQUIREMENT,
        autonomy: "Careful",
      }),
    )
    await waitUntilNoNewRequest()
    const askedAfter = daemonRequests.askedRequests().slice(askedBefore)
    const readsOfProjectData = askedAfter.filter(({ rpc }) =>
      /^(requirement|discussion|task|scheduler|permission|project\.(list|history))/.test(rpc),
    )
    expect(readsOfProjectData.filter(({ project }) => project === SEEDED_PROJECT)).toEqual([])
    expect(readsOfProjectData.filter(({ rpc }) => rpc === "project.list")).toHaveLength(1)
    const asTexts = readsOfProjectData.map(({ rpc, project }) => `${rpc} ${project}`)
    expect(asTexts).toEqual([...new Set(asTexts)])
    await page.close()
  }, 30_000)

  test("the first HTML shows the sidebar's frame, before the script runs", async () => {
    const page = await browser.newPage()
    await page.route(/\.js$/, () => undefined)
    await page.goto(await newSignInLink(), { waitUntil: "commit" })
    await page.getByText("Agent OS", { exact: true }).waitFor()
    await page.close()
  }, 30_000)

  test("the sidebar's frame stays while the daemon does not answer", async () => {
    const page = await browser.newPage()
    await page.routeWebSocket(/\/rpc/, () => undefined)
    await page.goto(await newSignInLink())
    expect(await page.getByText("Agent OS", { exact: true }).count()).toBe(1)
    await page.close()
  }, 30_000)

  test("Activity has its data before the press, also after a change that the user made", async () => {
    await chooseLevelOfSeededProject("Careful")
    const projects = await callOverUnixSocket((client) => client["project.list"]())
    const readableProjectCount = projects.filter(({ status }) => status === "ok").length
    const page = await browser.newPage()
    const daemonRequests = await watchDaemonRequests(page)
    await page.goto(await newSignInLink())
    await daemonRequests.waitForAnswersTo("project.history", readableProjectCount)
    await openProjectTab(page, "Permissions")
    await page.getByText("Hands-off", { exact: true }).click()
    await daemonRequests.waitForAnswersTo("project.history", 2 * readableProjectCount)
    daemonRequests.holdRequestsTo("project.history")
    await openTabOfOpenProject(page, "Activity")
    await page
      .getByText(/Rate-limit the public API/)
      .first()
      .waitFor()
    await page.close()
    await chooseLevelOfSeededProject("Careful")
  }, 30_000)

  test("Settings lists the models of an agent, and saves Auto and the highest effort", async () => {
    const modelled = AgentName.make("modelled")
    await callOverUnixSocket((client) =>
      client["agent.add"]({
        name: modelled,
        launch: { _tag: "Acp", command: process.execPath, args: [fakeAcpAgent, "models"] },
      }),
    )
    const page = await browser.newPage()
    const sentFrames: Array<string> = []
    page.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => sentFrames.push(String(payload))),
    )
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click()
    const model = page.getByRole("combobox", { name: "Model of modelled" })
    await model.click()
    await page.getByRole("option", { name: "Haiku" }).waitFor()
    expect(await page.getByRole("option").allTextContents()).toEqual([
      "Auto",
      "Same as in modelled",
      "Default (recommended)",
      "Opus",
      "Sonnet",
      "Haiku",
    ])
    await page.getByRole("option", { name: "Auto" }).click()
    await model.getByText("Auto").waitFor()
    const effort = page.getByRole("combobox", { name: "Highest reasoning effort of modelled" })
    await effort.click()
    await page.getByRole("option", { name: "medium" }).click()
    await effort.getByText("medium").waitFor()
    const savedSettings = async () =>
      (await callOverUnixSocket((client) => client["agent.list"]())).find(
        (agent) => agent.name === modelled,
      )?.modelSettings
    expect(await savedSettings()).toEqual({
      modelChoice: { _tag: "Auto" },
      effortLimit: { _tag: "UpTo", effort: "medium" },
    })
    expect(
      sentFrames.filter(
        (frame) => frame.includes("agent.modelOffer") && frame.includes("modelled"),
      ),
    ).toHaveLength(1)
    await page.close()
    await callOverUnixSocket((client) => client["agent.remove"]({ name: modelled }))
  }, 30_000)

  test("Settings shows this computer, changes how many agents run at once, and turns on desktop alerts", async () => {
    const page = await browser.newPage()
    const daemonAnswers: Array<string> = []
    page.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => daemonAnswers.push(String(payload))),
    )
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click()
    const computer = page.getByRole("region", { name: "This computer" })
    await computer.getByText("Agent OS", { exact: true }).waitFor()
    await page
      .getByRole("region", { name: "Coding agents" })
      .getByText("fake", { exact: true })
      .waitFor()
    const running = page.getByRole("region", { name: "Running tasks" })
    const agentsAtOnce = running.getByRole("textbox", { name: "Agents at once" })
    expect(await agentsAtOnce.inputValue()).toBe("2")
    await page.evaluate(() => {
      const seen: Array<string> = []
      Object.assign(window, { agentsAtOnceSeen: seen })
      const record = () => {
        const shown = document.querySelector<HTMLInputElement>('[aria-label="Agents at once"]')
        if (shown !== null && seen.at(-1) !== shown.value) seen.push(shown.value)
        requestAnimationFrame(record)
      }
      record()
    })
    await running.getByRole("button", { name: "More" }).click()
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLInputElement>('[aria-label="Agents at once"]')?.value === "3",
    )
    const settingsReloadedWithThree = () =>
      daemonAnswers.some((answer) => answer.includes('"execution.parallel":3'))
    while (!settingsReloadedWithThree()) await page.waitForTimeout(20)
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    expect(
      await page.evaluate(
        () => (window as unknown as { agentsAtOnceSeen: Array<string> }).agentsAtOnceSeen,
      ),
    ).toEqual(["2", "3"])
    const desktopAlerts = running.getByRole("switch", { name: "Desktop alerts" })
    expect(await desktopAlerts.getAttribute("aria-checked")).toBe("false")
    await desktopAlerts.click()
    await running.locator('[role="switch"][aria-checked="true"]').waitFor()
    await page
      .getByRole("region", { name: "Forge" })
      .getByRole("link", { name: "Set up a forge" })
      .click()
    await page.waitForURL("**/setup")
    await page.getByText("Forge", { exact: true }).waitFor()
    await page.close()
  }, 30_000)

  test("Setup: one press installs what is missing, the page shows how it goes, then comes the first project", async () => {
    const page = await browser.newPage()
    const computer = await fakeComputerSetup(page, NEW_COMPUTER)
    await page.goto(await newSignInLink())
    await page.goto(new URL("/setup", page.url()).href)
    await page.getByRole("heading", { name: "Set up this computer" }).waitFor()
    expect(await page.getByRole("navigation", { name: "Main" }).count()).toBe(0)
    const line = (title: string) => page.getByRole("listitem").filter({ hasText: title })
    await line("Git").getByText("Ready", { exact: true }).waitFor()
    await line("Claude Code").getByText("Will be installed").waitFor()
    await page.getByText("1 of 3 ready").waitFor()
    const install = page.getByRole("button", { name: "Install", exact: true })

    await page.getByRole("radio", { name: /My own Gitea/ }).click()
    expect(await install.isDisabled()).toBe(true)
    await line("Forge").getByText("Will be connected").waitFor()
    await page.getByText("1 of 3 ready").waitFor()
    await page.getByRole("radio", { name: /Managed Gitea/ }).click()
    await page.getByRole("checkbox", { name: "Codex" }).click()
    await install.click()
    await waitUntil(() => computer.installs.length === 1)
    expect(computer.installs).toEqual([{ forge: { _tag: "Managed" }, agents: ["claude", "codex"] }])

    const installs = { _tag: "InProgress", work: { _tag: "Installing" } } as const
    computer.show(
      computerSetupWith({
        forge: {
          _tag: "InProgress",
          work: { _tag: "Starting" },
        },
        claude: installs,
        codex: installs,
      }),
    )
    await page.getByRole("heading", { name: "Setting up this computer" }).waitFor()
    await page.getByText("Starting").waitFor()

    computer.show(
      computerSetupWith({
        forge: { _tag: "Failed", reason: "Could not download Gitea: no network" },
        claude: { _tag: "Ready" },
      }),
    )
    await page.getByText("no network", { exact: false }).waitFor()
    await page.getByRole("button", { name: "Try again" }).click()
    await waitUntil(() => computer.installs.length === 2)

    computer.show(READY_COMPUTER)
    await page.getByRole("heading", { name: "This computer is ready" }).waitFor()
    await page.getByText("3 of 3 ready").waitFor()
    await page.getByRole("button", { name: "Add a project" }).click()
    await page.getByRole("dialog", { name: "Choose a project folder" }).waitFor()
    await page.close()
  }, 30_000)

  test("on Setup only the right side scrolls; the glow panel stays in place", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 600 } })
    await fakeComputerSetup(page, NEW_COMPUTER)
    await page.goto(await newSignInLink())
    await page.goto(new URL("/setup", page.url()).href)
    await page.getByRole("button", { name: "Install", exact: true }).waitFor()
    const glowPanel = page.getByRole("complementary")
    expect((await glowPanel.boundingBox())?.y).toBe(0)

    await page.getByText("Coding agents", { exact: true }).hover()
    await page.mouse.wheel(0, 5_000)
    await page.waitForFunction(() => {
      const pageArea = document.querySelector("main")?.parentElement?.parentElement
      if (!pageArea || pageArea.scrollTop < 100) return false
      return pageArea.scrollTop + pageArea.clientHeight >= pageArea.scrollHeight - 1
    })
    expect((await glowPanel.boundingBox())?.y).toBe(0)
    await page.close()
  }, 30_000)

  test("while this computer is not ready, + goes to Setup, and the sidebar says what is wrong", async () => {
    const page = await browser.newPage()
    const stopped = { _tag: "Stopped", canStart: true } as const
    const computer = await fakeComputerSetup(
      page,
      computerSetupWith({ forge: stopped, claude: { _tag: "Ready" } }),
    )
    await page.goto(await newSignInLink())
    const sidebar = page.getByRole("navigation", { name: "Main" })
    await sidebar.getByText("The forge does not answer").waitFor()
    const starting = { _tag: "InProgress", work: { _tag: "Starting" } } as const
    computer.show(computerSetupWith({ forge: starting, claude: { _tag: "Ready" } }))
    await sidebar.getByText("Starting the forge").waitFor()
    expect(await sidebar.getByRole("link", { name: "Open setup" }).count()).toBe(0)
    computer.show(computerSetupWith({ forge: stopped, claude: { _tag: "Ready" } }))
    await sidebar.getByRole("link", { name: "Open setup" }).waitFor()
    await sidebar.getByRole("button", { name: "Add a project" }).click()
    await page.waitForURL("**/setup")
    await page.getByRole("button", { name: "Start the forge" }).click()
    await waitUntil(() => computer.installs.length === 1)
    expect(computer.installs).toEqual([{ agents: [] }])
    computer.show(READY_COMPUTER)
    await page.getByRole("link", { name: "Go to Home" }).click()
    await sidebar.getByRole("button", { name: "Add a project" }).waitFor()
    expect(await sidebar.getByRole("link", { name: "Open setup" }).count()).toBe(0)
    await page.close()
  }, 30_000)

  test("Setup with an agent that has no login: Sign in opens its page, then the computer is ready", async () => {
    const page = await browser.newPage()
    const ready = { _tag: "Ready" } as const
    const setupWithClaude = (claude: SetupPartState) => computerSetupWith({ forge: ready, claude })
    const computer = await fakeComputerSetup(
      page,
      setupWithClaude({ _tag: "SignedOut", canSignIn: true }),
    )
    await page.goto(await newSignInLink())
    const sidebar = page.getByRole("navigation", { name: "Main" })
    await sidebar.getByText("Claude Code is not signed in").waitFor()
    await sidebar.getByRole("link", { name: "Open setup" }).click()
    await page.getByRole("button", { name: "Sign in" }).click()
    await waitUntil(() => computer.installs.length === 1)
    expect(computer.installs).toEqual([{ agents: ["claude"] }])
    const work = { _tag: "WaitingForUser", action: "SignInInTheBrowser" } as const
    computer.show(setupWithClaude({ _tag: "InProgress", work }))
    await page.getByText("Sign in on the page that opened in your browser.").waitFor()
    computer.show(READY_COMPUTER)
    await page.getByRole("heading", { name: "This computer is ready" }).waitFor()
    await page.close()
  }, 30_000)

  test("Add codex asks before Agent OS installs its missing adapter; Not now installs nothing", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click()
    const agents = page.getByRole("region", { name: "Coding agents" })
    await agents.getByRole("button", { name: "Add codex" }).click()
    const offer = page.getByRole("dialog", { name: "Install the Codex adapter?" })
    await offer.getByRole("button", { name: "Install adapter" }).waitFor()
    await offer.getByRole("button", { name: "Not now" }).click()
    await offer.waitFor({ state: "detached" })
    expect(await agents.getByRole("button", { name: "Add codex" }).isEnabled()).toBe(true)
    await page.close()
  }, 30_000)

  test("Add a project goes into a git repo, then its name and look; with no forge it says why; a plain folder says it becomes a repository; a project folder is shown but cannot be added", async () => {
    const page = await browser.newPage()
    await fakeComputerSetup(page, READY_COMPUTER)
    await page.goto(await newSignInLink())
    await page.getByRole("button", { name: "Add a project" }).click()
    const dialog = page.getByRole("dialog", { name: "Choose a project folder" })
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "detached" })
    expect(
      await page
        .getByRole("button", { name: "Add a project" })
        .evaluate((opener) => opener === document.activeElement),
    ).toBe(true)
    await page.getByRole("button", { name: "Add a project" }).click()
    const folderPath = dialog.getByRole("navigation", { name: "Folder path" })
    await dialog.getByRole("button", { name: "many" }).click()
    await folderPath.getByText("many", { exact: true }).waitFor()
    await dialog.getByRole("button", { name: "folder-099" }).scrollIntoViewIfNeeded()
    await dialog.getByRole("button", { name: "folder-129" }).scrollIntoViewIfNeeded()
    await dialog.getByRole("button", { name: "Up one folder" }).click()
    await dialog.getByRole("button", { name: "code" }).waitFor()
    await dialog.getByText(/has repositories in it/).waitFor()
    expect(await dialog.getByRole("button", { name: "Use this folder" }).isDisabled()).toBe(true)
    await dialog.getByRole("button", { name: "code" }).click()
    await folderPath.getByText("code", { exact: true }).waitFor()
    await dialog.getByText("code has repositories in it", { exact: false }).waitFor()
    expect(await dialog.getByRole("button", { name: "Use this folder" }).isDisabled()).toBe(true)
    const addedFolder = dialog.getByRole("button", { name: /shop-web/ })
    await addedFolder.getByText("Added as shop-api").waitFor()
    expect(await addedFolder.isDisabled()).toBe(true)
    await dialog.getByRole("button", { name: "notes" }).click()
    await folderPath.getByText("notes", { exact: true }).waitFor()
    await dialog.getByText("notes is not a repository yet").waitFor()
    await folderPath.getByRole("button", { name: "code" }).click()
    await dialog.getByRole("button", { name: /^shop-api/ }).click()
    await folderPath.getByText("shop-api", { exact: true }).waitFor()
    await dialog.getByRole("button", { name: "src" }).click()
    await dialog.getByText("src is inside the repository shop-api", { exact: false }).waitFor()
    await dialog.getByRole("button", { name: "Open shop-api" }).click()
    await folderPath.getByText("shop-api", { exact: true }).waitFor()
    expect(await dialog.getByText("is not a repository yet").count()).toBe(0)
    await dialog.getByRole("button", { name: "Use this folder" }).click()
    const lookDialog = page.getByRole("dialog", { name: "Name, icon and color" })
    expect(await lookDialog.getByLabel("Name").inputValue()).toBe("shop-api")
    await lookDialog.getByRole("radio", { name: "blue" }).click()
    await lookDialog.getByRole("radio", { name: "rocket-2" }).click()
    await page.mouse.click(5, 5)
    await lookDialog.getByRole("button", { name: "Add project" }).click()
    await lookDialog
      .getByRole("alert")
      .getByText(/Not added/)
      .waitFor()
    await lookDialog.getByRole("button", { name: "Close" }).click()
    await lookDialog.waitFor({ state: "detached" })
    await page.getByRole("button", { name: "Add a project" }).click()
    await dialog.waitFor()
    await page.close()
  }, 30_000)

  test("a slow check of the open folder does not hold the folder list", async () => {
    const page = await browser.newPage()
    const heldCheckAnswers: Array<() => void> = []
    let holdsCheckAnswers = false
    await fakeComputerSetup(page, READY_COMPUTER, {
      tag: "project.folderUse",
      holds: () => holdsCheckAnswers,
      hold: (sendAnswer) => heldCheckAnswers.push(sendAnswer),
    })
    await page.goto(await newSignInLink())
    await page.getByRole("button", { name: "Add a project" }).click()
    const dialog = page.getByRole("dialog", { name: "Choose a project folder" })
    await dialog.getByText("has repositories in it", { exact: false }).waitFor()
    holdsCheckAnswers = true
    await dialog.getByRole("button", { name: "code" }).click()
    await dialog.getByRole("button", { name: "notes" }).waitFor()
    expect(await dialog.getByText("code has repositories in it", { exact: false }).count()).toBe(0)
    holdsCheckAnswers = false
    for (const sendHeldAnswer of heldCheckAnswers.splice(0)) sendHeldAnswer()
    await dialog.getByText("code has repositories in it", { exact: false }).waitFor()
    await page.close()
  }, 30_000)

  test("a project's Settings tab changes its icon and color, and Forget asks first", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Settings")
    const project = page.getByRole("region", { name: "Project" })
    await project.getByRole("button", { name: "Change icon and color" }).click()
    await project.getByRole("radio", { name: "teal" }).click()
    await project.getByRole("button", { name: "Save icon and color" }).click()
    await page
      .getByRole("navigation", { name: "Main" })
      .locator(".text-project-teal")
      .first()
      .waitFor()
    await project.getByRole("button", { name: "Forget", exact: true }).click()
    await project.getByRole("button", { name: "Forget it?" }).waitFor()
    await page.close()
  }, 30_000)

  test("a project's Settings tab shows the commands to confirm, and Confirm commands saves the typed ones", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Settings")
    const commands = page.getByRole("region", { name: "Commands" })
    await commands.getByText("Not confirmed yet").waitFor()
    await commands.getByRole("textbox", { name: "Install command" }).fill("bun install")
    await commands.getByRole("button", { name: "Add a check" }).click()
    await commands.getByRole("textbox", { name: "Check command 1" }).fill("bun run test")
    await commands.getByRole("button", { name: "Confirm commands" }).click()
    await commands.getByText("Confirmed", { exact: true }).waitFor()
    expect(await commands.getByRole("textbox", { name: "Check command 1" }).inputValue()).toBe(
      "bun run test",
    )
    expect(await commands.getByRole("button", { name: "Save commands" }).count()).toBe(0)
    await page.close()
  }, 30_000)

  test("the Run button shows when the project has a command: the first press asks, then it runs, shows its address and output, and stops", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Settings")
    const runButton = page.getByRole("button", { name: "Run", exact: true })
    expect(await runButton.count()).toBe(0)
    const composeFile = join(userHome, "code", "shop-web", "compose.yaml")
    await Bun.write(composeFile, "")
    await comeBackToTheWindow(page)
    await runButton.click()
    const dialog = page.getByRole("dialog", { name: "Run the app" })
    const command = dialog.getByRole("textbox", { name: "Run command" })
    expect(await command.inputValue()).toBe("docker compose up")
    await command.fill("echo ready at http://localhost:4321; sleep 30")
    await dialog.getByRole("button", { name: "Run" }).click()
    await dialog.waitFor({ state: "detached" })
    const open = page.getByRole("link", { name: "Open", exact: true })
    await open.waitFor()
    expect(await open.getAttribute("href")).toBe("http://localhost:4321")
    await page.getByRole("button", { name: "Show output" }).click()
    const output = page.getByRole("dialog", { name: "Output" })
    await output.getByText("ready at http://localhost:4321").waitFor()
    await output.getByRole("button", { name: "Close" }).click()
    await page.getByRole("button", { name: "Stop", exact: true }).click()
    await runButton.waitFor()
    const commands = page.getByRole("region", { name: "Commands" })
    const saved = commands.getByRole("textbox", { name: "Run command" })
    await saved.fill("echo gone wrong; exit 2")
    await commands.getByRole("button", { name: "Save command" }).click()
    await commands.getByRole("button", { name: "Save command" }).waitFor({ state: "detached" })
    await runButton.click()
    await page.getByRole("img", { name: "The app failed" }).waitFor()
    await page.getByRole("button", { name: "Show output" }).click()
    await output.getByText("The app ended with code 2.").waitFor()
    await output.getByRole("button", { name: "Close" }).click()
    await rm(composeFile)
    await saved.fill("echo done")
    await commands.getByRole("button", { name: "Save command" }).click()
    await commands.getByRole("button", { name: "Save command" }).waitFor({ state: "detached" })
    await runButton.click()
    await page.getByRole("img", { name: "The app failed" }).waitFor({ state: "detached" })
    await commands.getByRole("button", { name: "Clear command" }).click()
    await runButton.waitFor({ state: "detached" })
    await page.close()
  }, 30_000)

  test("a planned requirement takes a change as a new draft, and Cancel requirement asks first", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("link", { name: /Log in by email/ }).click()
    const planned = page.getByRole("dialog", { name: "Log in by email" })
    await planned.getByText("Planned", { exact: true }).waitFor()
    await planned.getByRole("textbox", { name: "What should change" }).fill("Also log in by phone")
    await page.keyboard.press("Enter")
    const replacement = page.getByRole("dialog", { name: "Also log in by phone" })
    await replacement.getByText("Draft", { exact: true }).waitFor()
    await replacement.getByText("Password or magic link?").waitFor()
    await page.goBack()
    await planned.getByRole("button", { name: "Cancel requirement" }).click()
    await planned.getByText("Cancel this requirement?").waitFor()
    await planned.getByRole("button", { name: "Keep it" }).click()
    await planned.getByRole("button", { name: "Cancel requirement" }).click()
    await planned
      .getByRole("region", { name: "Cancel this requirement?" })
      .getByRole("button", { name: "Cancel requirement" })
      .click()
    await planned.getByText("Cancelled", { exact: true }).waitFor()
    await planned
      .getByRole("status")
      .getByText(/^Cancelled\. \d+ unfinished tasks? (was|were) discarded/)
      .waitFor()
    await page.close()
  }, 30_000)

  test("Rename in the list and in the panel changes the name everywhere, and the chat stays", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("button", { name: "Actions of Rate-limit the public API" }).click()
    await page.getByRole("menuitem", { name: "Rename" }).click()
    const renameDialog = page.getByRole("dialog", { name: "Rename requirement" })
    const nameBox = renameDialog.getByRole("textbox", { name: "Name" })
    expect(await nameBox.inputValue()).toBe("Rate-limit the public API")
    await nameBox.fill("  ")
    expect(await renameDialog.getByRole("button", { name: "Rename" }).isDisabled()).toBe(true)
    await nameBox.fill("API limits")
    await page.keyboard.press("Enter")
    await renameDialog.waitFor({ state: "detached" })
    await page.getByRole("link", { name: /API limits/ }).click()
    const panel = page.getByRole("dialog", { name: "API limits" })
    await panel.getByText("Per API key, 600 a minute.").waitFor()
    await panel.getByRole("button", { name: "Rename" }).click()
    await renameDialog.waitFor()
    await page.keyboard.press("Escape")
    await renameDialog.waitFor({ state: "detached" })
    await panel.getByRole("button", { name: "Rename" }).click()
    await page.keyboard.type("Limits of the API")
    await page.keyboard.press("Enter")
    await renameDialog.waitFor({ state: "detached" })
    const renamedPanel = page.getByRole("dialog", { name: "Limits of the API" })
    await renamedPanel.getByText("Per API key, 600 a minute.").waitFor()
    await renamedPanel.getByRole("button", { name: "Close" }).click()
    await page.getByRole("link", { name: /Limits of the API/ }).waitFor()
    await page.close()
  }, 30_000)

  test("the effort of one requirement starts as the agent's limit, and a choice in its panel is saved", async () => {
    const draft = await callOverUnixSocket((client) =>
      client["requirement.add"]({
        project: SEEDED_PROJECT,
        text: "A draft that needs more effort" as RequirementText,
      }),
    )
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("link", { name: /A draft that needs more effort/ }).click()
    const panel = page.getByRole("dialog", { name: "A draft that needs more effort" })
    const effort = panel.getByRole("combobox", {
      name: "Highest reasoning effort of fake for this requirement",
    })
    await effort.getByText("medium").waitFor()
    await effort.click()
    await page.getByRole("option", { name: "No limit" }).click()
    await effort.getByText("No limit").waitFor()
    const savedLimit = async () =>
      (
        await callOverUnixSocket((client) =>
          client["requirement.get"]({ project: SEEDED_PROJECT, requirement: draft.id }),
        )
      ).requirement.effortLimit
    expect(await savedLimit()).toEqual({ _tag: "NoLimit" })
    await effort.click()
    await page.getByRole("option", { name: "medium" }).click()
    await effort.getByText("medium").waitFor()
    expect(await savedLimit()).toEqual({ _tag: "UpTo", effort: "medium" })
    const model = panel.getByRole("combobox", { name: "Model of fake for this requirement" })
    await model.getByText("Auto").waitFor()
    await model.click()
    await page.getByRole("option", { name: "Same as in fake" }).click()
    await model.getByText("Same as in fake").waitFor()
    const savedModelChoice = async () =>
      (
        await callOverUnixSocket((client) =>
          client["requirement.get"]({ project: SEEDED_PROJECT, requirement: draft.id }),
        )
      ).requirement.modelChoice
    expect(await savedModelChoice()).toEqual({ _tag: "AgentsOwnChoice" })
    await page.close()
  }, 30_000)

  test("Discard draft asks first, in the panel and in the list; the draft leaves the lists", async () => {
    const addDraft = (text: string) =>
      callOverUnixSocket((client) =>
        client["requirement.add"]({ project: SEEDED_PROJECT, text: text as RequirementText }),
      )
    await addDraft("A draft for the panel")
    await addDraft("A draft for the list")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    const discardDialog = page.getByRole("dialog", { name: "Discard this draft?" })
    await page.getByRole("link", { name: /A draft for the panel/ }).click()
    const panel = page.getByRole("dialog", { name: "A draft for the panel" })
    await panel.getByRole("button", { name: "Discard draft" }).click()
    await discardDialog.getByRole("button", { name: "Keep it" }).click()
    await discardDialog.waitFor({ state: "detached" })
    await panel.getByRole("button", { name: "Discard draft" }).click()
    await discardDialog.getByRole("button", { name: "Discard draft" }).click()
    await panel.waitFor({ state: "detached" })
    await page.getByRole("link", { name: /A draft for the panel/ }).waitFor({ state: "detached" })
    await openProjectTab(page, "Requirements")
    await page.getByRole("button", { name: "Actions of A draft for the list" }).click()
    await page.getByRole("menuitem", { name: "Discard draft" }).click()
    await discardDialog.getByText("A draft for the list").waitFor()
    await discardDialog.getByRole("button", { name: "Discard draft" }).click()
    await page.getByRole("link", { name: /A draft for the list/ }).waitFor({ state: "detached" })
    await page.close()
  }, 30_000)

  test("a tab with no sign-in asks for agent-os open", async () => {
    const origin = new URL(await newSignInLink()).origin
    const page = await browser.newPage()
    await page.goto(origin)
    await page.getByRole("heading", { name: "Connect to Agent OS" }).waitFor()
    await page.close()
  }, 30_000)

  test("a used sign-in link does not work again", async () => {
    const link = await newSignInLink()
    const first = await browser.newPage()
    await first.goto(link)
    await first.getByRole("img", { name: "Agent OS running" }).waitFor()
    const second = await browser.newPage()
    await second.goto(link)
    await second.getByRole("heading", { name: "Connect to Agent OS" }).waitFor()
    await first.close()
    await second.close()
  }, 30_000)

  test("in a short window the requirement panel keeps its title, and Lock and plan stays in view under a form that scrolls", async () => {
    await Effect.runPromise(seedLongShapedDraft())
    const windowHeight = 520
    const page = await browser.newPage({ viewport: { width: 1200, height: windowHeight } })
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.getByRole("link", { name: /Cut silent parts of a recording/ }).click()
    const panel = page.getByRole("dialog", { name: "Cut silent parts of a recording" })
    const lockAndPlan = panel.getByRole("button", { name: "Lock and plan" })
    await lockAndPlan.waitFor()
    await panel.getByText("Rendering the final video.").scrollIntoViewIfNeeded()
    await lockAndPlan.focus()
    const bottomOfLockAndPlan = await lockAndPlan.evaluate(
      (button) => button.getBoundingClientRect().bottom,
    )
    const titleStaysAtTheTop = await panel
      .getByRole("heading", { name: "Cut silent parts of a recording" })
      .evaluate((title) => {
        const dialog = title.closest("[role=dialog]") as HTMLElement
        return title.getBoundingClientRect().top >= dialog.getBoundingClientRect().top
      })
    expect(bottomOfLockAndPlan).toBeLessThanOrEqual(windowHeight)
    expect(titleStaysAtTheTop).toBe(true)
    await page.close()
  }, 30_000)

  test("a requirement that waited for another plan did not fail", async () => {
    const plannedRequirement = "req_01JGQ5000000000000000000R6" as RequirementId
    const waitingRequirement = "req_01JGQ5000000000000000000R7" as RequirementId
    await Effect.runPromise(seedLockedRequirement(plannedRequirement))
    await Effect.runPromise(seedLongShapedDraft(waitingRequirement))
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    await page.locator(`a[href$="${waitingRequirement}"]`).click()
    const panel = page.getByRole("dialog", { name: "Cut silent parts of a recording" })
    const lockAndPlan = panel.getByRole("button", { name: "Lock and plan" })
    await lockAndPlan.waitFor()
    const otherPlan = callOverUnixSocket((client) =>
      client["requirement.plan"]({ project: SEEDED_PROJECT, requirement: plannedRequirement }),
    )
    await page
      .locator("a", { hasText: "Print a receipt" })
      .getByText(/plans the tasks/)
      .waitFor()
    await lockAndPlan.click()
    await panel.getByText("Waits for another plan").waitFor()
    await otherPlan
    await panel.getByText("This requirement has no tasks yet").waitFor()
    await page.getByText("2 tasks planned", { exact: true }).waitFor()
    await page.getByRole("link", { name: "See the tasks" }).click()
    await page.getByRole("heading", { name: "Print a receipt" }).waitFor()
    await page.getByRole("link", { name: /Add the login API/ }).waitFor()
    await page.close()
    for (const requirement of [plannedRequirement, waitingRequirement])
      await callOverUnixSocket((client) =>
        client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement }),
      )
  }, 30_000)

  test("a running task shows live what its agent does, in the list and in the detail", async () => {
    const requirement = "req_01JGQ5000000000000000000R8" as RequirementId
    const task = "tsk_01JGQ5000000000000000000T8" as TaskId
    await Effect.runPromise(seedLockedRequirement(requirement))
    await Effect.runPromise(seedRunningTask(requirement, task))
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    const taskRow = page.getByRole("link", { name: /Print the total/ })
    await taskRow.getByText("Running", { exact: true }).waitFor()
    await writeAgentUpdate(task, { _tag: "Message", text: "I read the " })
    await writeAgentUpdate(task, { _tag: "Message", text: "receipt code." })
    await taskRow.getByText("I read the receipt code.").waitFor()
    await taskRow.click()
    const steps = page.getByRole("log", { name: "Steps of the agent, newest first" })
    await steps.getByText("I read the receipt code.").waitFor()
    await writeAgentUpdate(task, {
      _tag: "ToolCall",
      id: "t1",
      kind: "execute",
      title: "bun test",
      status: "in_progress",
    })
    await steps.getByText("bun test").waitFor()
    expect(await steps.getByRole("listitem").first().innerText()).toContain("bun test")
    await Effect.runPromise(seedQuestionThatBlocks(requirement, task))
    await page.goto(projectTabUrl(page, "tasks"))
    await taskRow.getByText("Question: Which currency?").waitFor()
    await page.close()
    await callOverUnixSocket((client) =>
      client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement }),
    )
  }, 30_000)

  test("a failed task says what to do, and Try again plans it again, in the list and in the detail", async () => {
    const retriedInList = {
      requirement: "req_01JGQ5000000000000000000R9" as RequirementId,
      task: "tsk_01JGQ5000000000000000000T9" as TaskId,
    }
    const retriedInDetail = {
      requirement: "req_01JGQ5000000000000000000RA" as RequirementId,
      task: "tsk_01JGQ5000000000000000000TA" as TaskId,
    }
    for (const { requirement, task } of [retriedInList, retriedInDetail]) {
      await Effect.runPromise(seedLockedRequirement(requirement))
      await Effect.runPromise(seedRunningTask(requirement, task))
      await Effect.runPromise(failRunningTask(task, "attempt 3: AgentStartError: no answer"))
    }
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    const linkOf = (task: TaskId) => page.locator(`a[href$="${task}"]`)
    await linkOf(retriedInList.task).getByText("It failed after 3 attempts: no answer").waitFor()
    const tryAgain = page.getByRole("button", { name: "Try again" })
    expect(await tryAgain.count()).toBe(2)
    await linkOf(retriedInList.task)
      .locator("..")
      .getByRole("button", { name: "Try again" })
      .click()
    await linkOf(retriedInList.task)
      .getByText("Failed", { exact: true })
      .waitFor({ state: "detached" })
    await linkOf(retriedInDetail.task).click()
    const detail = page.getByRole("complementary", { name: "Task" })
    await detail.getByText(/the agent goes on from the work on its branch\./).waitFor()
    await detail.getByRole("button", { name: "Try again" }).click()
    await tryAgain.waitFor({ state: "detached" })
    await detail.getByText(/It starts when/).waitFor()
    await page.close()
    for (const { requirement } of [retriedInList, retriedInDetail])
      await callOverUnixSocket((client) =>
        client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement }),
      )
  }, 30_000)

  test("the board has a column for each status; a card moves on its own, and the choice stays after a look at a task", async () => {
    const requirement = "req_01JGQ5000000000000000000RE" as RequirementId
    const task = "tsk_01JGQ5000000000000000000TE" as TaskId
    await Effect.runPromise(seedLockedRequirement(requirement))
    await Effect.runPromise(seedRunningTask(requirement, task))
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    await page.getByRole("radio", { name: "Board" }).click()
    expect(await page.getByRole("switch", { name: "Group by status" }).count()).toBe(0)
    const board = page.getByRole("region", { name: "Tasks by status" })
    const cardIn = (column: string) =>
      board.getByRole("region", { name: column }).locator(`a[href$="${task}"]`)
    await cardIn("Running").waitFor()
    await cardIn("Running").click()
    await page.getByRole("complementary", { name: "Task" }).waitFor()
    await openTabOfOpenProject(page, "Tasks")
    await cardIn("Running").waitFor()
    await Effect.runPromise(failRunningTask(task, "the agent made no commit"))
    // The test wrote the failure past the daemon: this makes the daemon send an event of the project.
    await chooseLevelOfSeededProject("Careful")
    await cardIn("Waiting for you").getByText("Failed", { exact: true }).waitFor()
    expect(await cardIn("Running").count()).toBe(0)
    await board.getByRole("button", { name: "Try again" }).click()
    await cardIn("Planned").waitFor()
    await page.close()
    await callOverUnixSocket((client) =>
      client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement }),
    )
  }, 30_000)

  test("a refused Try again names the task and says why, and the task is failed again", async () => {
    const requirement = "req_01JGQ5000000000000000000RB" as RequirementId
    const printTotal = "rpc:receipt.printTotal" as Contract
    const [refusedTask, otherFailedTask, taskWithSameWork] = [
      "tsk_01JGQ5000000000000000000TB",
      "tsk_01JGQ5000000000000000000TC",
      "tsk_01JGQ5000000000000000000TD",
    ] as [TaskId, TaskId, TaskId]
    await Effect.runPromise(seedLockedRequirement(requirement))
    await Effect.runPromise(seedPlannedTask(requirement, refusedTask, [printTotal]))
    await Effect.runPromise(seedPlannedTask(requirement, otherFailedTask))
    await Effect.runPromise(seedPlannedTask(requirement, taskWithSameWork, [printTotal]))
    for (const task of [refusedTask, otherFailedTask]) {
      await Effect.runPromise(startPlannedTask(task))
      await Effect.runPromise(failRunningTask(task, "the agent made no commit"))
    }
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    await page.locator(`a[href$="${refusedTask}"]`).click()
    const detail = page.getByRole("complementary", { name: "Task" })
    await detail.getByRole("button", { name: "Try again" }).click()
    await page.getByText(/^TASK-\d+ did not start again$/).waitFor()
    await page.getByText(/TASK-\d+ does the work of TASK-\d+ now/).waitFor()
    await detail.getByRole("button", { name: "Try again" }).waitFor()
    await page.locator(`a[href$="${otherFailedTask}"]`).click()
    await detail.getByRole("button", { name: "Try again" }).waitFor()
    await page.close()
    await callOverUnixSocket((client) =>
      client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement }),
    )
  }, 30_000)

  test("a long task list has only the rows near the window on the page; a scroll and the search reach the others", async () => {
    const requirement = "req_01JGQ5000000000000000000RM" as RequirementId
    const tasks = Array.from(
      { length: MORE_ROWS_THAN_THE_WINDOW },
      (_, index) => `tsk_01JGQ500000000000000000${String(index).padStart(3, "0")}` as TaskId,
    )
    await Effect.runPromise(seedLockedRequirement(requirement))
    for (const [index, task] of tasks.entries()) {
      await Effect.runPromise(
        seedPlannedTask(requirement, task, [], `src/line-${index}.ts` as RepoPath),
      )
    }
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Tasks")
    const rows = page.locator('main a[href*="/tasks/req"]')
    const lastRow = page.locator(`main a[href$="${tasks.at(-1)}"]`)
    await rows.first().waitFor()
    expect(await rows.count()).toBeLessThan(tasks.length)
    expect(await lastRow.count()).toBe(0)
    const firstRowAddress = await rows.first().getAttribute("href")
    await scrollPageToEnd(page)
    await page.locator(`main a[href="${firstRowAddress}"]`).waitFor({ state: "detached" })
    expect(await rows.count()).toBeLessThan(tasks.length)
    const search = page.getByRole("searchbox", { name: "Search tasks" })
    await search.fill("no task has these words")
    await page.getByText("No task matches.").waitFor()
    await search.fill("Print the total")
    await rows.first().waitFor()
    const number = (await rows.last().textContent())?.match(/TASK-\d+/)?.[0] ?? ""
    await search.fill(number)
    await rows.first().filter({ hasText: number }).waitFor()
    await search.fill("")
    await page.getByRole("radio", { name: "Board" }).click()
    const planned = page.getByRole("region", { name: "Planned" })
    for (const task of tasks) {
      await planned.locator(`a[href$="${task}"]`).waitFor({ state: "attached" })
    }
    await page.getByRole("radio", { name: "List" }).click()
    await page.close()
    await callOverUnixSocket((client) =>
      client["requirement.cancel"]({ project: SEEDED_PROJECT, requirement }),
    )
  }, 30_000)

  test("Usage shows the cost of each merged task and of failed attempts", async () => {
    const requirement = "req_01JGQ5000000000000000000S7" as RequirementId
    const task = "tsk_01JGQ5000000000000000000S7" as TaskId
    await Effect.runPromise(seedLockedRequirement(requirement))
    await Effect.runPromise(seedPlannedTask(requirement, task, [], "src/total.ts" as RepoPath))
    await Effect.runPromise(seedTaskMergedAfterFailedAttempt(requirement, task))
    await addFakeAgentAs("claude")
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await mainNavigation(page).getByRole("link", { name: "Usage" }).click()
    await page.getByRole("radio", { name: "Cost" }).waitFor()
    const amountCalled = (name: string) =>
      page
        .locator("dl > div", { has: page.getByRole("button", { name: `About ${name}` }) })
        .locator("dd")
    expect(await amountCalled("Failed attempts").textContent()).toBe("$0.75")
    expect(await amountCalled("Each merged task").textContent()).toMatch(/^\$\d+\.\d\d$/)
    await page.close()
    await removeAgent("claude")
  }, 30_000)

  test("a long requirement list has only the rows near the window on the page, and a search finds the others", async () => {
    const requirements = Array.from(
      { length: MORE_ROWS_THAN_THE_WINDOW },
      (_, index) => `req_01JGQ500000000000000000${String(index).padStart(3, "0")}` as RequirementId,
    )
    for (const requirement of requirements) {
      await Effect.runPromise(seedLockedRequirement(requirement))
    }
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await openProjectTab(page, "Requirements")
    const rows = page.locator('main a[href*="/requirements/req"]')
    await rows.first().waitFor()
    expect(await rows.count()).toBeLessThan(requirements.length)
    const search = page.getByRole("searchbox", { name: "Search requirements" })
    await search.fill("Export tasks as CSV")
    await page.getByRole("link", { name: /Export tasks as CSV/ }).waitFor()
    expect(await rows.count()).toBe(1)
    const rowBeforeThePanel = await rows.first().elementHandle()
    await rows.first().click()
    const panel = page.getByRole("dialog")
    await panel.getByRole("button", { name: "Close" }).click()
    await panel.waitFor({ state: "detached" })
    expect(await rowBeforeThePanel?.evaluate((row) => row.isConnected)).toBe(true)
    expect(await search.inputValue()).toBe("Export tasks as CSV")
    await search.fill("")
    await page.getByRole("switch", { name: "Group by status" }).click()
    const group = page
      .getByRole("region", { name: "DRAFT" })
      .getByRole("button", { name: /^Draft /i })
    await group.click()
    expect(await group.getAttribute("aria-expanded")).toBe("false")
    await search.fill("e")
    await group.click()
    await search.fill("")
    expect(await group.getAttribute("aria-expanded")).toBe("false")
    await group.click()
    await page.getByRole("switch", { name: "Group by status" }).click()
    await page.close()
  }, 30_000)

  test("an open tab shows when the daemon stops", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page.getByRole("img", { name: "Agent OS running" }).waitFor()
    await stopDaemon()
    await page.getByRole("heading", { name: "Agent OS stopped" }).waitFor()
    await page.close()
  }, 30_000)
})

/** What the home folder holds when the GUI first opens. */
type HomeBeforeSetup = "NoFolder" | "FolderLeftByUninstall"

const describeSetupFromTheGui = (homeBeforeSetup: HomeBeforeSetup) =>
  describe(`setup from the GUI, ${homeBeforeSetup}`, () => {
    let setupParent: string
    let setupHome: string
    let setupDaemonFiber: Fiber.Fiber<unknown, unknown>
    const setupDaemonSocket = () =>
      join(setupParent, `agent-os-setup-${process.getuid?.()}`, "daemon.sock")
    const fullDaemonSocket = () => join(setupHome, "daemon.sock")

    const callSetupDaemon = <A, E>(
      use: (
        client: RpcClient.FromGroup<typeof SetupDaemonServedRpcs, RpcClientError.RpcClientError>,
      ) => Effect.Effect<A, E>,
    ) =>
      Effect.runPromise(
        Effect.flatMap(RpcClient.make(SetupDaemonServedRpcs), use).pipe(
          Effect.scoped,
          Effect.provide(
            RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
              Layer.provide(RpcSerialization.layerNdjson),
              Layer.provide(BunSocket.layerNet({ path: setupDaemonSocket() })),
              Layer.provide(BunServices.layer),
            ),
          ),
        ),
      )

    const waitUntilAnswers = async (socketPath: string) => {
      for (let i = 0; i < 200 && !(await Effect.runPromise(socketAnswers(socketPath))); i++) {
        await Bun.sleep(20)
      }
    }

    beforeAll(async () => {
      setupParent = await mkdtemp(join(tmpdir(), "agent-os-gui-e2e-setup-"))
      setupHome = join(setupParent, "home")
      if (homeBeforeSetup === "FolderLeftByUninstall") {
        await mkdir(join(setupHome, "forge"), { recursive: true })
      }
      const daemonEnvironment = (handoverEnvironment: Record<string, string>) =>
        Layer.mergeAll(
          HomeAt(setupHome).pipe(Layer.provideMerge(BunServices.layer)),
          ConfigProvider.layer(
            ConfigProvider.fromEnvRecord({
              AGENT_OS_GUI_FILES: join(guiFolder, "dist"),
              TMPDIR: setupParent,
              ...handoverEnvironment,
            }),
          ),
        )
      /** `agent-os daemon run --setup`, but the new daemon of each restart runs in this process. */
      const runDaemonAndEachRestartInThisProcess = Effect.gen(function* () {
        let ending: DaemonRunEnding = yield* serveDaemonWithSetupMode({ setup: true }).pipe(
          Effect.provide(daemonEnvironment({})),
        )
        while (ending._tag === "RestartAsked") {
          ending = yield* serveDaemon.pipe(
            Effect.provide(daemonEnvironment(guiHandoverEnvironment(ending.handover))),
          )
        }
      })
      setupDaemonFiber = Effect.runFork(runDaemonAndEachRestartInThisProcess)
      await waitUntilAnswers(setupDaemonSocket())
    }, 30_000)

    afterAll(async () => {
      if (await Effect.runPromise(socketAnswers(fullDaemonSocket()))) {
        await Effect.runPromise(
          Effect.flatMap(RpcClient.make(DaemonServedRpcs), (client) =>
            client["daemon.shutdown"](),
          ).pipe(
            Effect.scoped,
            Effect.provide(
              RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
                Layer.provide(RpcSerialization.layerNdjson),
                Layer.provide(BunSocket.layerNet({ path: fullDaemonSocket() })),
                Layer.provide(BunServices.layer),
              ),
            ),
          ),
        )
      }
      await Effect.runPromise(Fiber.await(setupDaemonFiber))
      await rm(setupParent, { recursive: true, force: true })
    })

    test("a new computer asks before it makes the folder; after the yes the same tab shows the setup steps; Settings restarts, then stops Agent OS", async () => {
      const { url } = await callSetupDaemon((client) => client["gui.createSignInLink"]())
      const page = await browser.newPage()
      await page.goto(Redacted.value(url))
      if (homeBeforeSetup === "NoFolder") {
        await page.getByRole("heading", { name: "Welcome to Agent OS" }).waitFor()
        await page.getByText(setupHome, { exact: true }).waitFor()
        await page.getByRole("button", { name: "Create the folder" }).click()
      } else {
        await page.getByRole("heading", { name: "Use this folder for Agent OS?" }).waitFor()
        await page.getByRole("listitem").filter({ hasText: "forge" }).waitFor()
        await page.getByRole("button", { name: "Use this folder" }).click()
      }
      await page.getByRole("heading", { name: "Set up this computer" }).waitFor({ timeout: 20_000 })
      expect(new URL(page.url()).pathname).toBe("/setup")
      await page.getByRole("checkbox", { name: "Claude Code" }).waitFor()
      await page.getByRole("link", { name: "Do the rest later" }).click()
      const main = page.getByRole("main")
      await main.getByRole("link", { name: "Finish setup" }).waitFor()
      await page.reload()
      await page.waitForURL("**/setup")
      await fakeComputerSetup(page, READY_COMPUTER)
      await page.goto(new URL("/", page.url()).href)
      await main.getByText("No project yet").waitFor()
      await main.getByRole("button", { name: "Add a project" }).click()
      await page.getByRole("dialog", { name: "Choose a project folder" }).waitFor()
      await page.keyboard.press("Escape")
      await page
        .getByRole("dialog", { name: "Choose a project folder" })
        .waitFor({ state: "hidden" })
      const sidebar = page.getByRole("navigation", { name: "Main" })
      await sidebar.getByText("Your projects show here").waitFor()
      await sidebar.getByRole("button", { name: "Add a project", exact: true }).last().click()
      await page.getByRole("dialog", { name: "Choose a project folder" }).waitFor()
      await page.keyboard.press("Escape")
      await sidebar.getByRole("link", { name: "Settings" }).click()
      const restartAndStop = page.getByRole("region", { name: "Restart and stop" })
      await page.evaluate(() => Object.assign(window, { loadedBeforeTheRestart: true }))
      await restartAndStop.getByRole("button", { name: "Restart", exact: true }).click()
      await restartAndStop.getByRole("button", { name: "Restart now" }).click()
      await page.getByRole("heading", { name: "Restarting Agent OS" }).waitFor()
      await restartAndStop.getByRole("button", { name: "Restart", exact: true }).waitFor()
      expect(new URL(page.url()).pathname).toBe("/settings")
      expect(await page.evaluate(() => "loadedBeforeTheRestart" in window)).toBe(false)
      await restartAndStop.getByRole("button", { name: "Stop", exact: true }).click()
      await restartAndStop.getByRole("button", { name: "Stop now" }).click()
      await page.getByRole("heading", { name: "Agent OS stopped" }).waitFor()
      expect(await Effect.runPromise(socketAnswers(fullDaemonSocket()))).toBe(false)
      await page.close()
    }, 40_000)
  })

describeSetupFromTheGui("NoFolder")
describeSetupFromTheGui("FolderLeftByUninstall")
