# Agent OS

Requirements in, software out. A local daemon compiles requirements into a task graph and
runs coding agents (over ACP) on it. A forge is the source of truth.

Status: Phase 1, daemon service interfaces. See [docs/daemon-plan.md](docs/daemon-plan.md).

## Develop

```sh
bun install
bun run check   # biome + tsc
bun test
```

## Try the CLI (slice 1)

```sh
bun apps/cli/src/main.ts doctor          # tools on this device
bun apps/cli/src/main.ts setup           # asks before it creates ~/.agent-os
bun apps/cli/src/main.ts daemon start    # background daemon, log in ~/.agent-os/daemon.log
bun apps/cli/src/main.ts status
bun apps/cli/src/main.ts daemon stop
```

`AGENT_OS_HOME=/tmp/aos` uses another home. One binary: `cd apps/cli && bun run build`
gives `apps/cli/dist/agent-os`.
