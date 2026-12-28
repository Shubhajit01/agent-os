/**
 * `bun run --cwd apps/cli build`: one `agent-os` binary with the GUI files inside it (D9).
 *
 * The script runs only under Bun (it calls `bun build --compile`), so it uses Bun's own APIs:
 * `Bun.$` to run commands, `Bun.Glob` to list the GUI files, `Bun.write` to write the entry
 * (it makes the missing folders). Folders are `import.meta.dir` plus fixed relative parts.
 *
 * `AGENT_OS_VERSION` (set by the release workflow) is the version that the binary reports.
 */
import { $ } from "bun"

const cliFolder = `${import.meta.dir}/..`
const guiFolder = `${cliFolder}/../gui`
const guiFilesFolder = `${guiFolder}/dist`
const entryPath = `${cliFolder}/build/mainWithGuiFiles.ts`
const binaryPath = `${cliFolder}/dist/agent-os`
const guiFilesFolderSeenFromEntry = "../../gui/dist"
const releaseVersion = process.env.AGENT_OS_VERSION
const defineReleaseVersion = releaseVersion
  ? ["--define", `AGENT_OS_BUILD_VERSION=${JSON.stringify(releaseVersion)}`]
  : []

const buildGui = () => $`bun run build`.cwd(guiFolder)

const listGuiFiles = async () => {
  const paths = await Array.fromAsync(
    new Bun.Glob("**/*").scan({ cwd: guiFilesFolder, onlyFiles: true, dot: true }),
  )
  const sortedPaths = paths.map((path) => path.replaceAll("\\", "/")).sort()
  if (!sortedPaths.includes("index.html")) throw new Error(`${guiFilesFolder} has no index.html`)
  return sortedPaths
}

const entryWithGuiFiles = (paths: ReadonlyArray<string>) =>
  [
    "// Made by apps/cli/scripts/buildBinary.ts. Do not edit.",
    'import { runAgentOs } from "../src/RunAgentOs.ts"',
    ...paths.map(
      (path, i) =>
        `import guiFile${i} from ${JSON.stringify(`${guiFilesFolderSeenFromEntry}/${path}`)} with { type: "file" }`,
    ),
    "",
    "runAgentOs({",
    ...paths.map((path, i) => `  ${JSON.stringify(path)}: guiFile${i},`),
    "})",
    "",
  ].join("\n")

const writeEntryWithGuiFiles = (paths: ReadonlyArray<string>) =>
  Bun.write(entryPath, entryWithGuiFiles(paths))

// Decision: keep `--format esm`. Without it the binary fails at start with
// "import.meta only valid inside modules". `--bytecode` is not needed; it makes the binary start faster.
const compileBinaryWithGuiFiles = () =>
  $`bun build --compile --bytecode --format esm ${defineReleaseVersion} ${entryPath} --outfile ${binaryPath}`.cwd(
    cliFolder,
  )

await buildGui()
const guiFilePaths = await listGuiFiles()
await writeEntryWithGuiFiles(guiFilePaths)
await compileBinaryWithGuiFiles()
console.log(`Built apps/cli/dist/agent-os with ${guiFilePaths.length} GUI files inside.`)
