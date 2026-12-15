# sql

Schema helpers that map domain models to rows of `~/.agent-os/agent-os.sqlite` and back
(`row`, `nullable`, `json`, `singleton`). Each Layer that keeps state on the device defines its
table's row schema from its domain model with them. Pure `effect/Schema`: no I/O, no other
feature. The database itself (open, migrations) is `StateDatabaseSqlite` in `state/`.
