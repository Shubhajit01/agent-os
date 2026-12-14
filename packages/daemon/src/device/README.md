# device

This device and its Agent OS home folder.

- `Home`: paths only; never writes.
- `DeviceGuard`: setup consent and the write gate. Every write checks it first.
- `DeviceIdentity`: the device id and name (`device.json`).

- Slice: 1. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Yes: `DeviceGuardLive` (home, project links), `DeviceIdentityLive` (`device.json`). Only `HomeLive` and `DeviceGuardLive` read `$HOME`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
