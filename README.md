# Agent OS

**Requirements in, merged pull requests out.** Agent OS is a local-first orchestrator for AI
coding agents. You describe what you want in a chat. It turns that into a requirement, plans a
task dependency graph, runs agents such as Claude Code and Codex in parallel on isolated git
branches, and checks and merges their pull requests.

Built with TypeScript, Bun, Effect, XState, SQLite, SolidJS and Tailwind CSS. Agents connect
through the Agent Client Protocol (ACP).

## Why it exists

A coding agent is good at one task. A real feature is many tasks, with an order between them,
files they can fight over, and checks to pass. Agent OS does that coordination, so you only give
requirements and answer questions.

```mermaid
flowchart LR
  R[Chat about a requirement] --> P[Plan a task graph] --> E[Run agents in parallel] --> V[Check the pull request] --> M[Merge]
  V -- changes needed --> E
```

## Features

- **Requirement refinement by chat.** An agent with read-only access asks and clarifies, then you
  lock a structured requirement.
- **Task graph planning.** The agent proposes tasks. Deterministic code derives dependencies and
  file conflicts from them, and rejects loops and missing providers.
- **Parallel multi-agent execution.** Each task runs in its own git worktree. Tasks that touch the
  same files never run at the same time.
- **Automated pull request flow.** Install and check commands you confirm, merge gates, rework
  rounds when a check fails or you request changes, then squash merge.
- **Human in the loop.** Three autonomy levels, permission rules for agent tool calls, plan
  approval, and desktop alerts when an agent waits for you.
- **Cost control.** Model and reasoning effort by task difficulty, a token limit for each attempt,
  token and cost tracking, and a pause at your plan's usage limit.
- **Recovery.** Tasks of a crashed daemon are released and run again. Each state change is one
  SQLite transaction with an append-only history.
- **Web GUI and CLI.** A live task graph, task board, logs and activity, served by the local daemon.

## Architecture

```mermaid
flowchart LR
  GUI[Web GUI: SolidJS] -- WebSocket RPC --> D[Daemon: Bun + Effect]
  CLI[agent-os CLI] -- Unix socket RPC --> D
  D --> DB[(SQLite)]
  D -- ACP over stdio --> A[Claude Code, Codex, other ACP agents]
  D -- HTTP and git --> F[Gitea: code and pull requests]
```

One daemon on your computer holds all the state. The forge is a managed local Gitea, or your own
Gitea server. No Agent OS cloud service is involved. Your agents still call their own model
providers.

### Engineering highlights

| Area                 | What is in the code                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Domain-driven design | Feature folders, service interfaces first, then live implementations (Effect Layers)                |
| Typed APIs           | One `effect/rpc` contract for CLI and GUI; a Gitea client generated from its OpenAPI file           |
| Concurrency          | Task claims with leases and heartbeats; an XState state machine runs each project                   |
| Testing              | `bun test`, property-based tests (fast-check), end-to-end CLI and browser tests (Playwright)        |
| Code quality         | Strict TypeScript, Biome, custom lint rules (GritQL), Conventional Commits                          |
| Security             | Tokens in the OS keychain and redacted in logs; loopback-only servers; writes guarded to one folder |

## Quick start

You need macOS or Linux, git, and a Claude or Codex login.

```sh
curl -fsSL https://github.com/Shubhajit01/agent-os/releases/latest/download/install.sh | sh
agent-os                       # starts the daemon and opens the GUI
```

The script downloads the binary for your computer from the
[latest release](https://github.com/Shubhajit01/agent-os/releases/latest), checks its checksum, and
puts it in `~/.local/bin`. Add that folder to your `PATH` if the script tells you to. To upgrade,
run the same line again.

The GUI guides you through setup: the home folder, the forge, the agents and your first project.

### Build from source

You also need [Bun](https://bun.sh) 1.4 or later.

```sh
git clone https://github.com/Shubhajit01/agent-os.git
cd agent-os
bun install
bun run --cwd apps/cli build   # one binary with the GUI inside
./apps/cli/dist/agent-os       # starts the daemon and opens the GUI
```

### Use the CLI

With `agent-os` on your `PATH`:

```sh
agent-os setup                 # makes ~/.agent-os after you say yes
agent-os daemon start
agent-os forge setup           # managed local Gitea (--url for your own)
agent-os agent add claude      # or codex
cd ~/code/my-app
agent-os init                  # adds this repo as a project
agent-os req add "Add login with email"
agent-os req chat REQ-1 "<your answer>"   # repeat until it says "Structured form stored"
agent-os req lock REQ-1
agent-os req plan REQ-1        # tasks start on their own
agent-os tasks
```

`agent-os --help` lists all commands. `agent-os uninstall` removes Agent OS from this device. Then
delete the binary: `rm ~/.local/bin/agent-os`.

## Security and privacy

- Agent OS writes its files in `~/.agent-os` only, and only after you agree.
- Forge tokens go to the macOS Keychain or libsecret. A file with mode 0600 is the fallback, with
  your consent.
- Agent logins stay with the agent's own tool. Agent OS never holds them.
- The daemon and the managed Gitea listen on your computer only.

## Repository layout

| Path                    | Holds                                             |
| ----------------------- | ------------------------------------------------- |
| `apps/cli`              | The `agent-os` command                            |
| `apps/gui`              | The web GUI (SolidJS, Tailwind CSS, Vite)         |
| `packages/domain`       | Models, IDs and event schemas (`effect/Schema`)   |
| `packages/protocol`     | The daemon's local API (`effect/rpc`)             |
| `packages/daemon`       | The daemon, one folder for each feature           |
| `packages/gitea-client` | Generated, typed Gitea API client                 |
| `lint`                  | Custom lint rules, with tests                     |
| `docs`                  | How it works, and plans for what is not built yet |

## Development

```sh
bun run check    # lint, format, types, Effect diagnostics
bun test         # tests use a temporary home folder
bun run format   # fix lint and format
```

- Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/folder-layout.md](docs/folder-layout.md) first.
- Set `AGENT_OS_HOME` to use another home folder.
- To regenerate the Gitea client: add the `operationId` to
  `packages/gitea-client/scripts/generate.ts`, then run
  `bun run --cwd packages/gitea-client generate`. Keep `GITEA_VERSION` the same as the pinned
  binary in `GiteaBinaryForgeLive.ts`.
- The project is developed with AI agents: one agent writes a pull request and another reviews the larger or riskier ones.

## Documentation

- [Handbook](docs/handbook.md): the whole flow in plain words. Start here.
- [Architecture overview](docs/overview.md)
- [Knowledge base](docs/README.md): state, planning, execution, review, permissions and more
- [Plans](docs/plans/README.md): what is next

## Author

Designed and built by [Shubhajit](https://github.com/Shubhajit01) with [Claude](https://claude.ai), the AI model from Anthropic.
