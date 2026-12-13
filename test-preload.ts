import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Device guard rule 6: every `bun test` run gets its own temp home.
process.env.AGENT_OS_HOME = mkdtempSync(join(tmpdir(), "agent-os-test-home-"))
