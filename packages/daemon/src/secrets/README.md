# secrets

Secrets of this device (forge tokens). Never in events, logs or config files.

- `SecretStore`: set, get, remove by `SecretKey`.
- Backends: `SecretStoreKeychain` (OS secret manager, default), `SecretStoreFile` (0600 files, only with consent). `SecretStoreLive` picks one; the consent to files is the `file_secrets_consent` row of `agent-os.sqlite`.

- Slice: 2. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Yes: `SecretStoreFile`, `SecretStoreLive`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
