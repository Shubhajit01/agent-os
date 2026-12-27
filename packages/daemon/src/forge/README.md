# forge

Connect this device to a forge (local Gitea first) and talk to it.

- `ForgeConnector`: set up, status, disconnect, start on daemon start.
- Ports: `ForgeConnectionStore` (`forge` table + token), `ForgeHealthCheck` (HTTP), `LocalForge` (native Gitea binary), `ForgeApi` (repos and PRs: `GiteaForgeApiLive`; `forgeApiFake` in `testing/` for tests). The forge holds code and PRs only.
- `ForgeHandlers.ts`: handlers for `forge.*` RPCs.

- Docs: [docs/forge.md](../../../../docs/forge.md).
- Writes to disk: Yes: `GiteaBinaryForgeLive` (Gitea binary & data folder). `ForgeConnectionStoreSqlite` writes the `forge` row of `agent-os.sqlite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
