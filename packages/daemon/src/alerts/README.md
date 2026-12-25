# alerts

Desktop alerts for work that is blocked and needs the user (docs/plans/local-gui.md, D10).

- `DesktopAlerts`: while the daemon runs, an OS notification for each event that blocks work,
  when the setting `alerts.desktop` is `on`. The texts are `desktopAlertOfChange` and
  `desktopAlertOfPermissionRequest` (domain).
- `DesktopNotifier`: shows one notification. Live: `DesktopNotifierSystemCommand` (`osascript` on
  macOS, `notify-send` on Linux; the texts go as arguments of their own).

- Docs: [docs/gui.md](../../../../docs/gui.md).
- Writes to disk: No.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
