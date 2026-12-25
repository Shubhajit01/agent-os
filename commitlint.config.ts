import type { UserConfig } from "@commitlint/types"

// Conventional Commits. PRs are squash-merged, so the PR title becomes the commit on main.
// CI checks the PR title and each commit in the PR with this config. See CONTRIBUTING.md.
const config: UserConfig = {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      ["feat", "fix", "refactor", "perf", "test", "docs", "build", "ci", "chore", "revert"],
    ],
    // Optional scope. When present, it must be one of these.
    "scope-enum": [
      2,
      "always",
      ["domain", "protocol", "daemon", "cli", "gui", "lint", "deps", "repo"],
    ],
    // Allow names like DaemonClientUnixSocket in the subject.
    "subject-case": [0],
    "header-max-length": [2, "always", 100],
  },
}

export default config
