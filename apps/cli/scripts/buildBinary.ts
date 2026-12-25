// `bun run --cwd apps/cli build`: one `agent-os` binary with the GUI files inside it (D9).
// 1. Builds the GUI into apps/gui/dist. 2. Writes build/mainWithGuiFiles.ts, an entry that imports
// each GUI file with `type: "file"`, so `bun build --compile` puts it in the binary. 3. Compiles.
import { mkdir, readdir, writeFile } from "node:fs/promises"
import { join, relative } from "node:path"

const cliFolder = join(import.meta.dir, "..")
const guiFolder = join(cliFolder, "..", "gui")
const guiFilesFolder = join(guiFolder, "dist")
const entryFolder = join(cliFolder, "build")
const entryPath = join(entryFolder, "mainWithGuiFiles.ts")

const runOrThrow = (command: ReadonlyArray<string>, cwd: string) => {
  const result = Bun.spawnSync([...command], { cwd, stdout: "inherit", stderr: "inherit" })
  if (result.exitCode !== 0) throw new Error(`${command.join(" ")} exited with ${result.exitCode}`)
}

const guiFilePaths = async () =>
  (await readdir(guiFilesFolder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) =>
      relative(guiFilesFolder, join(entry.parentPath, entry.name)).replaceAll("\\", "/"),
    )
    .sort()

const entryWithGuiFiles = (paths: ReadonlyArray<string>) => {
  const importFrom = (path: string) => relative(entryFolder, join(guiFilesFolder, path))
  return [
    "// Made by apps/cli/scripts/buildBinary.ts. Do not edit.",
    'import { runAgentOs } from "../src/RunAgentOs.ts"',
    ...paths.map(
      (path, i) =>
        `import guiFile${i} from ${JSON.stringify(importFrom(path))} with { type: "file" }`,
    ),
    "",
    "runAgentOs({",
    ...paths.map((path, i) => `  ${JSON.stringify(path)}: guiFile${i},`),
    "})",
    "",
  ].join("\n")
}

runOrThrow(["bun", "run", "build"], guiFolder)
const paths = await guiFilePaths()
if (!paths.includes("index.html")) throw new Error(`${guiFilesFolder} has no index.html`)
await mkdir(entryFolder, { recursive: true })
await writeFile(entryPath, entryWithGuiFiles(paths))
runOrThrow(
  [
    "bun",
    "build",
    "--compile",
    "--bytecode",
    "--format",
    "esm",
    entryPath,
    "--outfile",
    join(cliFolder, "dist", "agent-os"),
  ],
  cliFolder,
)
console.log(`Built apps/cli/dist/agent-os with ${paths.length} GUI files inside.`)
