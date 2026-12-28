import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonCoreRpcs, GuiSignInRpcs, TaskRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { ConfigProvider, Effect, Exit, Fiber, Layer, Redacted, Schema } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { Consent, DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { EmbeddedGuiFiles, guiHandoverEnvironment } from "../../gui/index.ts"
import { socketAnswers } from "../../lifecycle/index.ts"
import { serveDaemon } from "../../main/index.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-gui-server-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const socket = () => join(root, "daemon.sock")
const env = (dir: string) => HomeAt(dir).pipe(Layer.provideMerge(BunServices.layer))

const setUpHome = (dir: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        yield* Schema.decodeEffect(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
    }).pipe(Effect.provide(DeviceGuardLive.pipe(Layer.provide(env(dir))))),
  )

const UnixSocketRpcs = DaemonCoreRpcs.merge(GuiSignInRpcs)

const callOverUnixSocket = <A, E>(
  use: (
    client: RpcClient.FromGroup<typeof UnixSocketRpcs, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) =>
  Effect.flatMap(RpcClient.make(UnixSocketRpcs), use).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socket() })),
        Layer.provide(BunServices.layer),
      ),
    ),
  )

/**
 * Starts the daemon, gets a sign-in link over the Unix socket, runs `use`, then stops the daemon
 * if it still runs. Gives the end of the daemon's run.
 */
const withRunningDaemon = async (
  use: (signInLink: URL) => Promise<void>,
  environmentVariables: Record<string, string> = {},
  embeddedGuiFiles: Layer.Layer<never> = Layer.empty,
) => {
  await setUpHome(root)
  const fiber = Effect.runFork(
    serveDaemon.pipe(
      Effect.provide(
        Layer.mergeAll(
          env(root),
          ConfigProvider.layer(ConfigProvider.fromEnvRecord(environmentVariables)),
          embeddedGuiFiles,
        ),
      ),
    ),
  )
  try {
    for (let i = 0; i < 100 && !(await Effect.runPromise(socketAnswers(socket()))); i++) {
      await Bun.sleep(20)
    }
    const { url } = await Effect.runPromise(
      callOverUnixSocket((client) => client["gui.createSignInLink"]()),
    )
    await use(new URL(Redacted.value(url)))
  } finally {
    if (await Effect.runPromise(socketAnswers(socket()))) {
      await Effect.runPromise(callOverUnixSocket((client) => client["daemon.shutdown"]()))
    }
  }
  return await Effect.runPromise(Fiber.await(fiber))
}

const waitUntilTheSocketIsSilent = async () => {
  for (let i = 0; i < 100 && (await Effect.runPromise(socketAnswers(socket()))); i++) {
    await Bun.sleep(20)
  }
}

const codeIn = (signInLink: URL) => new URLSearchParams(signInLink.hash.slice(1)).get("code") ?? ""

const postSession = (signInLink: URL, code: string, origin = signInLink.origin) =>
  fetch(new URL("/session", signInLink.origin), {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code }),
  })

/** Resolves with "open" or "refused". Bun's WebSocket takes extra headers, unlike a browser's. */
const tryWebSocket = (signInLink: URL, token: string, origin = signInLink.origin) =>
  new Promise<"open" | "refused">((resolve) => {
    const address = new URL(`/rpc?token=${token}`, signInLink.origin)
    address.protocol = "ws:"
    const webSocket = new WebSocket(address, { headers: { origin } } as never)
    webSocket.onopen = () => {
      webSocket.close()
      resolve("open")
    }
    webSocket.onerror = () => resolve("refused")
  })

const GuiProbeRpcs = DaemonCoreRpcs.merge(TaskRpcs)

/** An RPC client over the GUI WebSocket, as the page has one: with our Origin and a token. */
const callOverWebSocket = <A, E>(
  signInLink: URL,
  token: string,
  use: (
    client: RpcClient.FromGroup<typeof GuiProbeRpcs, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) => {
  const address = new URL(`/rpc?token=${token}`, signInLink.origin)
  address.protocol = "ws:"
  const webSocketWithOurOrigin = Layer.succeed(Socket.WebSocketConstructor)(
    (url) => new WebSocket(url, { headers: { origin: signInLink.origin } } as never) as never,
  )
  return Effect.flatMap(RpcClient.make(GuiProbeRpcs), use).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerJson),
        Layer.provide(Socket.layerWebSocket(address.href)),
        Layer.provide(webSocketWithOurOrigin),
      ),
    ),
  )
}

const signIn = async (signInLink: URL) => {
  const response = await postSession(signInLink, codeIn(signInLink))
  return ((await response.json()) as { token: string }).token
}

describe("DaemonServerWebSocket", () => {
  test("the GUI calls the same handlers as the CLI", async () => {
    await withRunningDaemon(async (signInLink) => {
      const token = await signIn(signInLink)
      const status = await Effect.runPromise(
        callOverWebSocket(signInLink, token, (client) => client["daemon.status"]()),
      )
      expect(status.home).toBe(root)
    })
  })

  test("the GUI can stop the daemon", async () => {
    await withRunningDaemon(async (signInLink) => {
      const token = await signIn(signInLink)
      await Effect.runPromise(
        callOverWebSocket(signInLink, token, (client) =>
          client["daemon.shutdown"]().pipe(Effect.timeout("2 seconds")),
        ),
      )
      for (let i = 0; i < 100 && (await Effect.runPromise(socketAnswers(socket()))); i++) {
        await Bun.sleep(20)
      }
      expect(await Effect.runPromise(socketAnswers(socket()))).toBe(false)
    })
  })

  test("a restart from the GUI hands the GUI port and a new sign-in code to the next daemon, which accepts the code once", async () => {
    let addressBefore = ""
    let codeInTheReply = ""
    const endOfTheRunBefore = await withRunningDaemon(async (signInLink) => {
      addressBefore = signInLink.origin
      const token = await signIn(signInLink)
      const { signInCode } = await Effect.runPromise(
        callOverWebSocket(signInLink, token, (client) =>
          client["daemon.restartInNewProcess"]().pipe(Effect.timeout("2 seconds")),
        ),
      )
      codeInTheReply = Redacted.value(signInCode)
      const answerOfTheDaemonBefore = await postSession(signInLink, codeInTheReply).then(
        (response) => response.status,
        () => "no answer",
      )
      expect(answerOfTheDaemonBefore).not.toBe(200)
      await waitUntilTheSocketIsSilent()
    })
    if (!Exit.isSuccess(endOfTheRunBefore) || endOfTheRunBefore.value._tag !== "RestartAsked") {
      throw new Error(`the run did not end as a restart: ${String(endOfTheRunBefore)}`)
    }
    const { handover } = endOfTheRunBefore.value
    expect(handover.guiPort).toBe(Number(new URL(addressBefore).port))
    expect(Redacted.value(handover.signInCode)).toBe(codeInTheReply)
    await withRunningDaemon(async (signInLink) => {
      expect(signInLink.origin).toBe(addressBefore)
      expect((await postSession(signInLink, codeInTheReply)).status).toBe(200)
      expect((await postSession(signInLink, codeInTheReply)).status).toBe(401)
    }, guiHandoverEnvironment(handover))
  })

  test("the GUI cannot get the forge token", async () => {
    await withRunningDaemon(async (signInLink) => {
      const token = await signIn(signInLink)
      const refusal = await Effect.runPromise(
        callOverWebSocket(signInLink, token, (client) =>
          Effect.exit(
            client["task.gitCredential"]({
              project: `prj_01JF${"0".repeat(21)}1` as never,
              task: `tsk_01JF${"0".repeat(21)}1` as never,
              host: "127.0.0.1",
            }),
          ).pipe(Effect.timeout("2 seconds")),
        ),
      )
      expect(String(refusal)).toContain("Unknown request tag: task.gitCredential")
      const statusAfter = await Effect.runPromise(
        callOverUnixSocket((client) => client["daemon.status"]()),
      )
      expect(statusAfter.home).toBe(root)
    })
  })

  test("a sign-in link gives a session that opens the WebSocket", async () => {
    await withRunningDaemon(async (signInLink) => {
      expect(signInLink.hostname).toBe("127.0.0.1")
      const response = await postSession(signInLink, codeIn(signInLink))
      expect(response.status).toBe(200)
      const { token } = (await response.json()) as { token: string }
      expect(await tryWebSocket(signInLink, token)).toBe("open")
    })
  })

  test("a code works only once", async () => {
    await withRunningDaemon(async (signInLink) => {
      expect((await postSession(signInLink, codeIn(signInLink))).status).toBe(200)
      expect((await postSession(signInLink, codeIn(signInLink))).status).toBe(401)
    })
  })

  test("another origin gets no session and no WebSocket", async () => {
    await withRunningDaemon(async (signInLink) => {
      const fromOtherPage = await postSession(signInLink, codeIn(signInLink), "http://evil.example")
      expect(fromOtherPage.status).toBe(403)
      const response = await postSession(signInLink, codeIn(signInLink))
      const { token } = (await response.json()) as { token: string }
      expect(await tryWebSocket(signInLink, token, "http://evil.example")).toBe("refused")
    })
  })

  test("the WebSocket refuses a missing or wrong token", async () => {
    await withRunningDaemon(async (signInLink) => {
      expect(await tryWebSocket(signInLink, "")).toBe("refused")
      expect(await tryWebSocket(signInLink, "0".repeat(64))).toBe("refused")
    })
  })

  test("a request with another Host is refused, so DNS rebinding gets nothing", async () => {
    await withRunningDaemon(async (signInLink) => {
      const response = await fetch(new URL("/session", signInLink.origin), {
        method: "POST",
        headers: { host: "evil.example", origin: signInLink.origin },
        body: JSON.stringify({ code: codeIn(signInLink) }),
      })
      expect(response.status).toBe(403)
    })
  })

  test("the daemon stops at once while a GUI tab keeps its WebSocket open", async () => {
    const started = Date.now()
    await withRunningDaemon(async (signInLink) => {
      const token = await signIn(signInLink)
      const address = new URL(`/rpc?token=${token}`, signInLink.origin)
      address.protocol = "ws:"
      const openTab = new WebSocket(address, { headers: { origin: signInLink.origin } } as never)
      await new Promise((resolve) => {
        openTab.onopen = resolve
      })
    })
    expect(Date.now() - started).toBeLessThan(3000)
  }, 30_000)

  test("serves the built GUI files, and a page path gets index.html", async () => {
    const guiFiles = await mkdtemp(join(tmpdir(), "agent-os-gui-files-"))
    await mkdir(join(guiFiles, "assets"), { recursive: true })
    await writeFile(join(guiFiles, "index.html"), "<p>the app</p>")
    await writeFile(join(guiFiles, "assets", "app.js"), "console.log(1)")
    await writeFile(join(guiFiles, ".hidden"), "no")
    try {
      await withRunningDaemon(
        async (signInLink) => {
          const get = (path: string) => fetch(`${signInLink.origin}${path}`)
          const home = await get("/")
          expect(await home.text()).toBe("<p>the app</p>")
          expect(home.headers.get("content-security-policy")).toContain("default-src 'self'")
          expect(await (await get("/tasks")).text()).toBe("<p>the app</p>")
          const script = await get("/assets/app.js")
          expect(await script.text()).toBe("console.log(1)")
          expect(script.headers.get("cache-control")).toContain("immutable")
          expect(home.headers.get("cache-control")).toBe("no-cache")
          expect((await get("/.hidden")).status).toBe(404)
          expect((await get("/assets/missing.js")).status).toBe(404)
          expect(await (await get("/%2e%2e/%2e%2e/etc/hostname")).text()).toBe("<p>the app</p>")
        },
        { AGENT_OS_GUI_FILES: guiFiles },
      )
    } finally {
      await rm(guiFiles, { recursive: true, force: true })
    }
  })

  test("serves the GUI files inside the binary; AGENT_OS_GUI_FILES wins over them", async () => {
    const binaryFiles = await mkdtemp(join(tmpdir(), "agent-os-binary-files-"))
    const folderFiles = await mkdtemp(join(tmpdir(), "agent-os-folder-files-"))
    await writeFile(join(binaryFiles, "index-x1.html"), "<p>from the binary</p>")
    await writeFile(join(binaryFiles, "app-x2.js"), "console.log(2)")
    await writeFile(join(folderFiles, "index.html"), "<p>from the folder</p>")
    const embedded = Layer.succeed(EmbeddedGuiFiles, {
      pathInBinaryOf: {
        "index.html": join(binaryFiles, "index-x1.html"),
        "assets/app.js": join(binaryFiles, "app-x2.js"),
      },
    })
    try {
      await withRunningDaemon(
        async (signInLink) => {
          const get = (path: string) => fetch(`${signInLink.origin}${path}`)
          expect(await (await get("/tasks")).text()).toBe("<p>from the binary</p>")
          const script = await get("/assets/app.js")
          expect(await script.text()).toBe("console.log(2)")
          expect(script.headers.get("content-type")).toContain("javascript")
          expect((await get("/assets/missing.js")).status).toBe(404)
          expect(await (await get("/constructor")).text()).toBe("<p>from the binary</p>")
        },
        {},
        embedded,
      )
      await withRunningDaemon(
        async (signInLink) => {
          expect(await (await fetch(signInLink.origin)).text()).toBe("<p>from the folder</p>")
        },
        { AGENT_OS_GUI_FILES: folderFiles },
        embedded,
      )
    } finally {
      await rm(binaryFiles, { recursive: true, force: true })
      await rm(folderFiles, { recursive: true, force: true })
    }
  })

  test("without GUI files, a page says how to build them", async () => {
    await withRunningDaemon(async (signInLink) => {
      const response = await fetch(signInLink.origin)
      expect(response.status).toBe(404)
      expect(await response.text()).toContain("AGENT_OS_GUI_FILES")
    })
  })
})
