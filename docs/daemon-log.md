# The daemon's log

What the daemon does and which errors it meets, in one file: `~/.agent-os/daemon.log` (mode 0600). The
file is the source of truth: the daemon writes to it, and `daemon.logs` reads it. What an agent did in
one task is in its run log ([execution.md](execution.md), `task.logs`).

```mermaid
flowchart LR
  E[Main events and errors] --> L[DaemonLoggerToFile: full cause, secrets hidden]
  L --> F[(daemon.log)]
  C[stdout and stderr, such as a crash] --> F
  F -- daemon.logs --> G[Logs dialog of the GUI]
  S[log.keptForMinutes] -- each minute --> F
```

## What is in it

One entry is the time (UTC), the level and the message on one line, then its details, indented:

```text
2026-12-26T18:35:53.097Z INFO    agent-os daemon 1.0.0 on /Users/me/.agent-os/daemon.sock (mac, dmn_…)
2026-12-26T18:35:55.950Z WARNING agent.add failed
  AgentStartError: claude-agent-acp is not on the PATH
```

| What                                                             | Written by                                       |
| ---------------------------------------------------------------- | ------------------------------------------------ |
| Requirements, plans, tasks, PRs, and when work pauses or goes on | `logProjectEventsWhileTheDaemonRuns`             |
| Each call of the CLI or the GUI that failed, with its reason     | `LogFailedCalls` (`rpc/`), on every server       |
| Start and stop of the daemon and of each agent, each setup step  | the feature itself, with `Effect.log...`         |
| An attempt that ended with an error, with the full cause         | `TaskAttempts` (`execution/`)                    |
| The error that stopped the daemon, also at its start             | `runDaemon`                                      |
| The last words of a crash (no time, no level)                    | the process itself: its stdout goes to this file |

`textOfFailure` writes a failure in full: the tag, text and fields of our own errors, the stack of any
other error, and what caused it. `hideSecrets` then hides tokens, passwords and keys. Our errors hold
none; this is for the text of other programs that an error repeats.

A setup daemon has no home folder yet, so its log is `daemon.log` in its private temp folder. When the
same process becomes the full daemon, it writes to the home folder.

## How long it is kept

The setting `log.keptForMinutes`: 30 (default), 60, 90, 150, 240, 390 or 630 ("Keep logs for" in the
GUI's Settings). The daemon deletes older
entries at its start and then each minute (`deleteOldLogEntriesEachMinute`). Entries of the daemon that
ran before stay until they are that old. The age of a crash is not known (no time), so it stays until
the next entry with a time is that old.

## How it is read

`daemon.logs` streams groups of entries: first all that the file has, oldest first, then new ones. The
daemon looks at the file (each 300 ms) only while a caller follows. The GUI follows only while its
Logs dialog is open ([gui.md](gui.md#logs)). To follow the file in a terminal:
`tail -F ~/.agent-os/daemon.log`.
