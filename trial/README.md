# Trial: Agent OS code in other styles (do not merge)

`req lock` and one agent run of a task, written again to compare with the Effect code in
`packages/daemon`. Each version does the same work and has the same 9 tests.

| Folder              | Run the tests                                  |
| ------------------- | ---------------------------------------------- |
| `plain-typescript/` | `bun test trial/plain-typescript`              |
| `go/`               | `cd trial/go && go test -race ./...`           |
| `python/`           | `cd trial/python && python3 -m pytest tests`   |
| `rust/`             | `cd trial/rust && cargo test`                  |
