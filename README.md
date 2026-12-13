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
