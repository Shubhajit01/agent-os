# uninstall

Remove Agent OS from this device (`agent-os uninstall`).

- `Uninstaller`: `uninstall({ removeForgeData })` gives an `UninstallReport`.

- Docs: [docs/handbook.md](../../../../docs/handbook.md) (Remove Agent OS).
- Live: `UninstallerLive` (`live/`): `ProjectRegistry`, `Git`, `ForgeConnectionStore`,
  `LocalForge`, `DeviceGuard`.
- Writes to disk: no own writes. It asks git to delete its refs, `LocalForge` to stop/remove the local binary, and
  `DeviceGuard.removeHome` to remove the home folder.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
