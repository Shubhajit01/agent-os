# forge

Connect this device to a forge (local Gitea first) and talk to it.

- `ForgeConnector`: set up, status, disconnect, start on daemon start.
- Ports: `ForgeConnectionStore` (`forge.json` + token), `ForgeHealthCheck` (HTTP), `LocalForgeContainer` (docker), `ForgeApi` (repos: `GiteaForgeApiLive`; issues and PRs in slice 6), `Outbox` (later).
- `ForgeHandlers.ts`: handlers for `forge.*` RPCs.

- Slice: 2. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Yes: `ForgeConnectionStoreLive`, `GiteaLocalForgeContainerLive`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
