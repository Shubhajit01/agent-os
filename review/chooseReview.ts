/** The model that reviews a pull request, or that nobody has to. */
export type ReviewChoice = "no reviewer" | "sonnet" | "opus"

export interface ChangedFile {
  readonly path: string
  readonly pathBeforeRename?: string | undefined
  readonly changedLines: number
}

const fewestChangedLinesThatNeedReview = 100

/** State, secrets, git, disk, permissions, the scheduler, and the checks and review themselves. */
const riskyPaths: ReadonlyArray<RegExp> = [
  /^packages\/daemon\/src\/(agent|device|execution|forge|git|gui|lifecycle|log|permission|project|rpc|secrets|setup|sql|state|uninstall)\//,
  /^packages\/daemon\/src\/(planning|requirement)\/live\//,
  /(Sqlite|Permission|Secret|Credential|migrations)[^/]*\.ts$/,
  /^apps\/cli\/src\/commands\//,
  /^apps\/gui\/src\/features\/(connection|permissions|setup)\//,
  /^packages\/protocol\//,
  /^(\.agents|\.claude|\.githooks|\.github|lint|review)\//,
  /(^|\/)(package\.json|bun\.lock|tsconfig\.json)$/,
  /^(AGENTS\.md|CLAUDE\.md|CONTRIBUTING\.md|biome\.json|bunfig\.toml|commitlint\.config\.ts|test-preload\.ts)$/,
]

const isRiskyPath = (path: string): boolean => riskyPaths.some((pattern) => pattern.test(path))

export const chooseReview = (changedFiles: ReadonlyArray<ChangedFile>): ReviewChoice => {
  const touchesRiskyPath = changedFiles.some(
    (file) =>
      isRiskyPath(file.path) ||
      (file.pathBeforeRename !== undefined && isRiskyPath(file.pathBeforeRename)),
  )
  if (touchesRiskyPath) return "opus"
  const changedLines = changedFiles.reduce((total, file) => total + file.changedLines, 0)
  return changedLines < fewestChangedLinesThatNeedReview ? "no reviewer" : "sonnet"
}
