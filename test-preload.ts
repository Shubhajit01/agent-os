import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Device guard rule 6: every `bun test` run gets its own temp home.
process.env.AGENT_OS_HOME = mkdtempSync(join(tmpdir(), "agent-os-test-home-"))

// Tests never read the developer's git config: no commit signing, no push hooks, same as CI.
process.env.GIT_CONFIG_GLOBAL = "/dev/null"
process.env.GIT_CONFIG_NOSYSTEM = "1"
