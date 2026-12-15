# forge

Connect this device to a forge (local Gitea first) and talk to it.

- `ForgeConnector`: set up, status, disconnect, start on daemon start.
- Ports: `ForgeConnectionStore` (`forge` table + token), `ForgeHealthCheck` (HTTP), `LocalForgeContainer` (docker), `ForgeApi` (repos: `GiteaForgeApiLive`; PRs in slice 6). The forge holds code and PRs only.
- `ForgeHandlers.ts`: handlers for `forge.*` RPCs.

- Slice: 2. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Yes: `GiteaLocalForgeContainerLive` (Gitea data folder). `ForgeConnectionStoreSqlite` writes the `forge` row of `agent-os.sqlite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
