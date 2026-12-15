/**
 * The schema of `~/.agent-os/agent-os.sqlite`, one entry per version (`PRAGMA user_version`).
 * Never edit a shipped entry: add a new one. Every row has a `project_id`.
 */
export const MIGRATIONS: ReadonlyArray<ReadonlyArray<string>> = [
  // 1: the Core state tables (docs/core-state.md, "Tables").
  [
    `CREATE TABLE requirements (
      project_id TEXT NOT NULL,
      id TEXT NOT NULL,
      version INTEGER NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL,
      compiled TEXT,
      PRIMARY KEY (project_id, id)
    ) STRICT`,
    `CREATE TABLE tasks (
      project_id TEXT NOT NULL,
      id TEXT NOT NULL,
      requirement_id TEXT NOT NULL,
      requirement_version INTEGER NOT NULL,
      parent TEXT,
      spec TEXT NOT NULL,
      status TEXT NOT NULL,
      claimed_by TEXT,
      lease_until INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      pr_number INTEGER,
      pr_url TEXT,
      note TEXT,
      PRIMARY KEY (project_id, id),
      FOREIGN KEY (project_id, requirement_id) REFERENCES requirements (project_id, id),
      FOREIGN KEY (project_id, parent) REFERENCES tasks (project_id, id)
    ) STRICT`,
    `CREATE INDEX tasks_status ON tasks (project_id, status)`,
    `CREATE TABLE edges (
      project_id TEXT NOT NULL,
      from_task TEXT NOT NULL,
      to_task TEXT NOT NULL,
      PRIMARY KEY (project_id, from_task, to_task),
      FOREIGN KEY (project_id, from_task) REFERENCES tasks (project_id, id),
      FOREIGN KEY (project_id, to_task) REFERENCES tasks (project_id, id)
    ) STRICT`,
    `CREATE TABLE discussions (
      project_id TEXT NOT NULL,
      id TEXT NOT NULL,
      requirement_id TEXT NOT NULL,
      question TEXT NOT NULL,
      blocks TEXT NOT NULL,
      status TEXT NOT NULL,
      answer TEXT,
      PRIMARY KEY (project_id, id),
      FOREIGN KEY (project_id, requirement_id) REFERENCES requirements (project_id, id)
    ) STRICT`,
    `CREATE TABLE history (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      at TEXT NOT NULL,
      actor TEXT NOT NULL,
      change TEXT NOT NULL
    ) STRICT`,
    `CREATE INDEX history_subject ON history (project_id, subject, seq)`,
    // Set only inside Store.forgetProject: the one path that may delete history rows.
    `CREATE TABLE forgetting (project_id TEXT PRIMARY KEY) STRICT`,
    `CREATE TRIGGER history_no_update BEFORE UPDATE ON history
      BEGIN SELECT RAISE(ABORT, 'history is append-only'); END`,
    `CREATE TRIGGER history_no_delete BEFORE DELETE ON history
      WHEN NOT EXISTS (SELECT 1 FROM forgetting WHERE project_id = OLD.project_id)
      BEGIN SELECT RAISE(ABORT, 'history is append-only'); END`,
  ],
]
