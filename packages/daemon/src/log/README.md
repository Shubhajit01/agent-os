# log

The daemon's own log. The file `<home>/daemon.log` is the source of truth: the daemon writes to it, and
the GUI shows what is in it. What an agent did in a task is not here: that is `RunLog` (`agent/`).

- `DaemonLog`: append, follow, delete old entries. Live: `DaemonLogFile` (`live/`).
- `live/DaemonLogger.ts`: sends each `Effect.log...` of the daemon to the log, with the full cause of
  an error and with secrets hidden (`hideSecrets.ts`).
- `logText.ts`: the format of an entry, both ways: `<time> <level> <message>`, then indented details.
- `logProjectEvents.ts`: one line for each main event of a project (`DaemonEvents`).
- `deleteOldLogEntries.ts`: deletes entries older than the setting `log.keptForMinutes`, each minute.
- `DaemonLogHandlers.ts`: handler for `daemon.logs`.

- Docs: [docs/daemon-log.md](../../../../docs/daemon-log.md).
- Writes to disk: Yes: `DaemonLogFile` (`daemon.log` in the home folder).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
