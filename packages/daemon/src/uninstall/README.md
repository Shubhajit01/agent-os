# uninstall

Remove Agent OS from this device (`agent-os uninstall`).

- `Uninstaller`: `uninstall({ removeForgeData })` gives an `UninstallReport`.

- Docs: [docs/handbook.md](../../../../docs/handbook.md) (Remove Agent OS).
- Live: `UninstallerLive` (`live/`): `ProjectRegistry`, `Git`, `ForgeConnectionStore`,
  `LocalForgeContainer`, `DeviceGuard`.
- Writes to disk: no own writes. It asks git to remove a remote, Docker to remove a container, and
  `DeviceGuard.removeHome` to remove the home folder.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
