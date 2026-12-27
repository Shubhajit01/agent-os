import type { SetupWork } from "@agent-os/domain"
import {
  Config,
  type Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schedule,
  Stream,
} from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home, searchPathWithDockerDesktop } from "../../device/index.ts"
import { ToolProbe } from "../../lifecycle/index.ts"
import { DockerDesktop, DockerNotReady, type DockerState } from "../DockerDesktop.ts"
import { type ComputerSystem, systemOfThisComputer } from "./computerSystem.ts"
import { runSetupCommand, type SetupCommand } from "./runSetupCommand.ts"

export interface DockerDesktopOptions {
  /** Default: the system of this computer. */
  readonly system?: ComputerSystem
  /** Where apps are. Default: `/Applications`. */
  readonly applicationsFolder?: string
  /** Where the commands are (`docker`, `hdiutil`, `ditto`, `codesign`, `open`). Default: the PATH. */
  readonly searchPath?: string
  /** Time between two asks to the engine while it starts. Default: 2 seconds. */
  readonly timeBetweenChecks?: Duration.Input
  /**
   * How long an installed Docker may start before we say that it can wait for the user, and open it
   * again. Default: 30 seconds.
   */
  readonly usualStartTime?: Duration.Input
  /** How long the engine has to answer after Docker Desktop opened. Default: 20 minutes. */
  readonly longestStartTime?: Duration.Input
}

/** Docker's own download links: https://docs.docker.com/desktop/setup/install/mac-install/ */
const dockerDesktopDownloadUrl = () =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the processor type
  `https://desktop.docker.com/mac/main/${process.arch === "arm64" ? "arm64" : "amd64"}/Docker.dmg`

/** Apple's id of Docker Inc. Every app that Docker signs has it. */
const SIGNED_BY_DOCKER_INC = '=anchor apple generic and certificate leaf[subject.OU] = "9BNSXJN65R"'

/** A new number is shown after this many bytes, so that a fast download does not flood the tab. */
const BYTES_BETWEEN_TWO_REPORTS = 2_000_000

/** A `docker` command can hang while Docker Desktop starts. */
const ENGINE_ANSWER_LIMIT = "5 seconds"

const ACCEPT_THE_TERMS: SetupWork = { _tag: "WaitingForUser", action: "AcceptTheDockerTerms" }

/** `DockerDesktop` with Docker's own download and the commands of macOS. */
export const makeDockerDesktop = (options: DockerDesktopOptions = {}) =>
  Layer.effect(
    DockerDesktop,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const http = yield* HttpClient.HttpClient
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const guard = yield* DeviceGuard
      const home = yield* Home
      const tools = yield* ToolProbe
      const processPath = yield* Config.String("PATH").pipe(Effect.orElseSucceed(() => ""))
      const searchPath =
        options.searchPath ?? searchPathWithDockerDesktop(processPath, home.userHome)
      const system = options.system ?? systemOfThisComputer()
      const applicationsFolder = options.applicationsFolder ?? "/Applications"
      const dockerApp = path.join(applicationsFolder, "Docker.app")
      const unfinishedDockerApp = path.join(applicationsFolder, "Docker.app.agent-os-unfinished")
      const downloadFolder = path.join(home.root, "docker-download")
      const diskImage = path.join(downloadFolder, "Docker.dmg")
      const openedDiskImage = path.join(downloadFolder, "disk")

      const run = (file: string, ...args: ReadonlyArray<string>) =>
        runSetupCommand(spawner, { file, args, searchPath } satisfies SetupCommand)

      const runOrFail = (whatFailed: string, file: string, ...args: ReadonlyArray<string>) =>
        Effect.flatMap(run(file, ...args), ({ succeeded, problem }) =>
          succeeded
            ? Effect.void
            : Effect.fail(new DockerNotReady({ reason: `${whatFailed}: ${problem}` })),
        )

      const notReady = (whatFailed: string) => (error: { readonly message: string }) =>
        new DockerNotReady({ reason: `${whatFailed}: ${error.message}` })

      const engineAnswers = run("docker", "version", "--format", "{{.Server.Version}}").pipe(
        Effect.map(({ succeeded }) => succeeded),
        Effect.timeoutOption(ENGINE_ANSWER_LIMIT),
        Effect.map(Option.getOrElse(() => false)),
      )

      const dockerAppIsInstalled = fs.exists(dockerApp).pipe(Effect.orElseSucceed(() => false))

      const stateWithNoEngine: Effect.Effect<DockerState> =
        system === "macOS"
          ? Effect.map(dockerAppIsInstalled, (isInstalled) =>
              isInstalled
                ? { _tag: "Stopped", canStart: true }
                : { _tag: "Missing", canInstall: true },
            )
          : Effect.map(tools.find("docker"), (docker) =>
              docker.path === undefined
                ? { _tag: "Missing", canInstall: false }
                : { _tag: "Stopped", canStart: false },
            )

      const state = Effect.flatMap(engineAnswers, (answers) =>
        answers ? Effect.succeed<DockerState>({ _tag: "Ready" }) : stateWithNoEngine,
      )

      const deleteDownloadFolder = fs
        // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite in makeDownloadFolder
        .remove(downloadFolder, { recursive: true, force: true })
        .pipe(Effect.ignore)

      /** A crash can leave it open, and then its folder cannot be deleted. */
      const closeDiskImage = run("hdiutil", "detach", "-force", openedDiskImage)

      const makeDownloadFolder = Effect.gen(function* () {
        yield* guard.allowWrite(downloadFolder)
        yield* closeDiskImage
        yield* deleteDownloadFolder
        // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite above
        yield* fs.makeDirectory(downloadFolder, { recursive: true, mode: 0o700 })
      }).pipe(Effect.mapError(notReady("Could not make a folder for the download")))

      const downloadDiskImage = (showWork: ShowWork) =>
        Effect.gen(function* () {
          const response = yield* http
            .get(dockerDesktopDownloadUrl())
            .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))
          const contentLength = Number(response.headers["content-length"])
          const totalBytes = contentLength > 0 ? { totalBytes: contentLength } : {}
          let receivedBytes = 0
          let reportedBytes = 0
          const showProgress = (chunk: Uint8Array) => {
            receivedBytes += chunk.byteLength
            if (receivedBytes - reportedBytes < BYTES_BETWEEN_TWO_REPORTS) return Effect.void
            reportedBytes = receivedBytes
            return showWork({ _tag: "Downloading", receivedBytes, ...totalBytes })
          }
          yield* showWork({ _tag: "Downloading", receivedBytes, ...totalBytes })
          // biome-ignore lint/plugin/fs-write-via-guard: inside the home folder, checked with allowWrite in makeDownloadFolder
          const diskImageFile = fs.sink(diskImage)
          yield* response.stream.pipe(Stream.tap(showProgress), Stream.run(diskImageFile))
        }).pipe(Effect.mapError(notReady("Could not download Docker Desktop")))

      const openDiskImage = Effect.acquireRelease(
        runOrFail(
          "Could not open the download",
          "hdiutil",
          "attach",
          "-nobrowse",
          "-readonly",
          "-noautoopen",
          "-mountpoint",
          openedDiskImage,
          diskImage,
        ),
        () => closeDiskImage,
      )

      const deleteUnfinishedDockerApp = fs
        // biome-ignore lint/plugin/fs-write-via-guard: our own unfinished copy in Applications, after the user's yes to the install
        .remove(unfinishedDockerApp, { recursive: true, force: true })
        .pipe(Effect.ignore)

      const copyDockerAppUnderUnfinishedName = Effect.gen(function* () {
        yield* deleteUnfinishedDockerApp
        yield* runOrFail(
          "Could not copy Docker Desktop to Applications",
          "ditto",
          path.join(openedDiskImage, "Docker.app"),
          unfinishedDockerApp,
        )
      })

      const checkThatDockerIncSignedTheCopy = runOrFail(
        "The downloaded app is not from Docker",
        "codesign",
        "--verify",
        "--deep",
        "--strict",
        `-R${SIGNED_BY_DOCKER_INC}`,
        unfinishedDockerApp,
      )

      const giveTheCopyItsRealName = fs
        // biome-ignore lint/plugin/fs-write-via-guard: the install in Applications that the user said yes to; it fails when a Docker.app is there
        .rename(unfinishedDockerApp, dockerApp)
        .pipe(Effect.mapError(notReady("Could not add Docker Desktop to Applications")))

      const install = (showWork: ShowWork) =>
        Effect.gen(function* () {
          yield* Effect.acquireRelease(makeDownloadFolder, () => deleteDownloadFolder)
          yield* downloadDiskImage(showWork)
          yield* showWork({ _tag: "Installing" })
          yield* openDiskImage
          yield* Effect.addFinalizer(() => deleteUnfinishedDockerApp)
          yield* copyDockerAppUnderUnfinishedName
          yield* checkThatDockerIncSignedTheCopy
          yield* giveTheCopyItsRealName
        }).pipe(Effect.scoped)

      const openDockerDesktop = runOrFail("Could not open Docker Desktop", "open", "-a", dockerApp)

      const openDockerDesktopBehindOtherWindows = runOrFail(
        "Could not open Docker Desktop",
        "open",
        "-g",
        "-a",
        dockerApp,
      )

      const waitUntilTheEngineAnswers = engineAnswers.pipe(
        Effect.repeat({
          until: (answers) => answers,
          schedule: Schedule.spaced(options.timeBetweenChecks ?? "2 seconds"),
        }),
        Effect.asVoid,
      )

      const waitForTheUsualStartTime = Effect.sleep(options.usualStartTime ?? "30 seconds")

      /** macOS ignores an `open` of an app that is still closing, so one `open` is not enough. */
      const openAgainUntilItRuns = openDockerDesktopBehindOtherWindows.pipe(
        Effect.ignore,
        Effect.andThen(waitForTheUsualStartTime),
        Effect.forever,
      )

      const helpASlowStart = (showWork: ShowWork) =>
        waitForTheUsualStartTime.pipe(
          Effect.andThen(showWork(ACCEPT_THE_TERMS)),
          Effect.andThen(openAgainUntilItRuns),
        )

      const openAndWaitForTheEngine = (
        open: Effect.Effect<void, DockerNotReady>,
        showWork: ShowWork,
        firstWork: SetupWork,
      ) =>
        Effect.gen(function* () {
          yield* open
          yield* showWork(firstWork)
          yield* Effect.raceFirst(waitUntilTheEngineAnswers, helpASlowStart(showWork)).pipe(
            Effect.timeoutOrElse({
              duration: options.longestStartTime ?? "20 minutes",
              orElse: () =>
                Effect.fail(
                  new DockerNotReady({
                    reason: "Docker Desktop did not start. Look for a question in its window.",
                  }),
                ),
            }),
          )
        })

      const startStopped = (
        stopped: Extract<DockerState, { _tag: "Stopped" }>,
        open: Effect.Effect<void, DockerNotReady>,
        showWork: ShowWork,
      ) =>
        stopped.canStart
          ? openAndWaitForTheEngine(open, showWork, { _tag: "Starting" })
          : Effect.fail(
              new DockerNotReady({ reason: "Start Docker with: sudo systemctl start docker" }),
            )

      return DockerDesktop.of({
        state,
        startInstalled: (showWork) =>
          Effect.gen(function* () {
            const now = yield* state
            switch (now._tag) {
              case "Ready":
                return
              case "Stopped":
                return yield* startStopped(now, openDockerDesktopBehindOtherWindows, showWork)
              case "Missing":
                return yield* new DockerNotReady({ reason: "Docker is not installed." })
            }
          }).pipe(Effect.withSpan("DockerDesktop.startInstalled")),
        installAndStart: (showWork) =>
          Effect.gen(function* () {
            const now = yield* state
            switch (now._tag) {
              case "Ready":
                return
              case "Stopped":
                return yield* startStopped(now, openDockerDesktop, showWork)
              case "Missing":
                if (!now.canInstall) {
                  return yield* new DockerNotReady({
                    reason: "Install Docker Engine with the package manager of this computer.",
                  })
                }
                yield* install(showWork)
                return yield* openAndWaitForTheEngine(openDockerDesktop, showWork, ACCEPT_THE_TERMS)
            }
          }).pipe(Effect.withSpan("DockerDesktop.installAndStart")),
      })
    }),
  )

type ShowWork = (work: SetupWork) => Effect.Effect<void>

/** Downloads over `fetch`. */
export const DockerDesktopLive = makeDockerDesktop().pipe(Layer.provide(FetchHttpClient.layer))
