import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Runs the statements of one migration in order. */
const statements = (list: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    for (const statement of list) yield* sql.unsafe(statement)
  })

/**
 * The schema of `~/.agent-os/agent-os.sqlite` for `SqliteMigrator` (`fromRecord`): keys are
 * `<id>_<name>`. Never edit a shipped entry: add a new one. Plain DDL, so the triggers sit
 * next to the tables. Each table's row schema sits with the Layer that uses it (`rows.ts` for
 * the Core state); `ProjectStateStoreSqlite.test.ts` checks that they match.
 */
export const MIGRATIONS: Record<string, Effect.Effect<void, unknown, SqlClient.SqlClient>> = {
  // The Core state tables (docs/state.md, "Tables").
  "1_core_state": statements([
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
    // Set only inside deleteProjectState (ProjectRegistry.forget): the one path that may delete history rows.
    `CREATE TABLE forgetting (project_id TEXT PRIMARY KEY) STRICT`,
    `CREATE TRIGGER history_no_update BEFORE UPDATE ON history
      BEGIN SELECT RAISE(ABORT, 'history is append-only'); END`,
    `CREATE TRIGGER history_no_delete BEFORE DELETE ON history
      WHEN NOT EXISTS (SELECT 1 FROM forgetting WHERE project_id = OLD.project_id)
      BEGIN SELECT RAISE(ABORT, 'history is append-only'); END`,
  ]),
  // This device's own records, once JSON files in ~/.agent-os (docs/state.md, "Local records").
  "2_local_records": statements([
    `CREATE TABLE device (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      device_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT`,
    `CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      repo TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      forge TEXT NOT NULL
    ) STRICT`,
    // A repo is one project: commands find their project by repo path.
    `CREATE UNIQUE INDEX projects_repo ON projects (repo)`,
    `CREATE TABLE forge (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      provider TEXT NOT NULL,
      mode TEXT NOT NULL,
      url TEXT NOT NULL,
      user TEXT NOT NULL,
      connected_at TEXT NOT NULL
    ) STRICT`,
    `CREATE TABLE file_secrets_consent (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      via TEXT NOT NULL,
      at TEXT NOT NULL
    ) STRICT`,
  ]),
  // Coding agents on this device (docs/agents.md). At most one default agent.
  "3_agents": statements([
    `CREATE TABLE agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      command TEXT NOT NULL,
      args TEXT NOT NULL,
      protocol_version INTEGER NOT NULL,
      adapter_name TEXT,
      adapter_version TEXT,
      added_at TEXT NOT NULL,
      is_default INTEGER NOT NULL CHECK (is_default IN (0, 1))
    ) STRICT`,
    `CREATE UNIQUE INDEX agents_one_default ON agents (is_default) WHERE is_default = 1`,
  ]),
  // One agent interface, a driver per launch kind (docs/agents.md): `command` and `args`
  // become `launch` (JSON of `AgentLaunch`); `protocol_version` is ACP only. Old rows are ACP.
  "4_agent_drivers": statements([
    `CREATE TABLE agents_new (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      launch TEXT NOT NULL,
      protocol_version INTEGER,
      adapter_name TEXT,
      adapter_version TEXT,
      added_at TEXT NOT NULL,
      is_default INTEGER NOT NULL CHECK (is_default IN (0, 1))
    ) STRICT`,
    `INSERT INTO agents_new
      SELECT id, name, json_object('_tag', 'Acp', 'command', command, 'args', json(args)),
        protocol_version, adapter_name, adapter_version, added_at, is_default
      FROM agents`,
    `DROP TABLE agents`,
    `ALTER TABLE agents_new RENAME TO agents`,
    `CREATE UNIQUE INDEX agents_one_default ON agents (is_default) WHERE is_default = 1`,
  ]),
  // Requirement refinement (docs/requirements.md): a draft is shaped in a chat with an
  // agent, then locked. `compiled` becomes `structured`; no requirement was compiled before.
  "5_requirement_refinement": statements([
    `ALTER TABLE requirements RENAME COLUMN compiled TO structured`,
    `ALTER TABLE requirements ADD COLUMN locked_at TEXT`,
    `UPDATE requirements SET status = 'draft' WHERE status = 'compiled'`,
    `CREATE TABLE requirement_messages (
      project_id TEXT NOT NULL,
      requirement_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (project_id, requirement_id, seq),
      FOREIGN KEY (project_id, requirement_id) REFERENCES requirements (project_id, id)
    ) STRICT`,
  ]),
  // Device settings (`agent-os settings`): one row per key that the user set. A key with no row
  // has its default. `value` is JSON.
  "6_settings": statements([
    `CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT`,
  ]),
  // Review and merge: the PR text from `task.verified` (JSON), and how many times the
  // PullRequestSync sent the task back to the agent.
  "7_review": statements([
    `ALTER TABLE tasks ADD COLUMN pull_request_text TEXT`,
    `ALTER TABLE tasks ADD COLUMN rework_rounds INTEGER NOT NULL DEFAULT 0`,
  ]),
  // Change a requirement (slice 8): the link between a requirement and the one it replaces, and
  // when the PullRequestSync closed the PR of a discarded task.
  "8_change": statements([
    `ALTER TABLE requirements ADD COLUMN replaces TEXT`,
    `ALTER TABLE requirements ADD COLUMN replaced_by TEXT`,
    `ALTER TABLE tasks ADD COLUMN pr_closed_at TEXT`,
  ]),
  // The local GUI: the icon and color the user picked for a project (JSON), none until then.
  "9_project_appearance": statements([`ALTER TABLE projects ADD COLUMN appearance TEXT`]),
  // What agents may do (docs/permissions.md): the rules the user gave and each project's autonomy
  // level. Both go with their project (forget deletes the project row).
  "10_permissions": statements([
    `CREATE TABLE permission_rules (
      id TEXT PRIMARY KEY,
      project TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      verdict TEXT NOT NULL,
      tool_kind TEXT NOT NULL,
      subject_pattern TEXT NOT NULL,
      scope TEXT NOT NULL,
      given_at TEXT NOT NULL,
      UNIQUE (project, verdict, tool_kind, subject_pattern, scope)
    ) STRICT`,
    `CREATE TABLE project_autonomy (
      project TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
      autonomy TEXT NOT NULL
    ) STRICT`,
  ]),
  // The name the user gave a requirement, none until then.
  "11_requirement_name": statements([`ALTER TABLE requirements ADD COLUMN name TEXT`]),
  // What each agent session used (docs/spending.md). No reference to `projects`: the spending of a
  // forgotten project stays.
  "12_agent_runs": statements([
    `CREATE TABLE agent_runs (
      id TEXT PRIMARY KEY,
      project TEXT NOT NULL,
      agent TEXT NOT NULL,
      work TEXT NOT NULL,
      started_at TEXT NOT NULL,
      usage TEXT NOT NULL
    ) STRICT`,
    `CREATE INDEX agent_runs_started_at ON agent_runs (started_at)`,
    `CREATE INDEX agent_runs_project ON agent_runs (project)`,
  ]),
  // The model and highest effort that the user wants for each agent (docs/plans/model-routing.md).
  "13_agent_model_settings": statements([
    `ALTER TABLE agents ADD COLUMN model_settings TEXT NOT NULL
      DEFAULT '{"modelChoice":{"_tag":"AgentsOwnChoice"},"effortLimit":{"_tag":"NoLimit"}}'`,
  ]),
  // The owner's default limit (2026-12-27): Medium, and High only when the user chooses it. The
  // setting shipped the same day with no limit, so no user chose "No limit" yet.
  "14_agent_effort_limit_medium": statements([
    `UPDATE agents SET model_settings = json_set(model_settings, '$.effortLimit',
      json('{"_tag":"UpTo","effort":"medium"}'))
      WHERE json_extract(model_settings, '$.effortLimit._tag') = 'NoLimit'`,
  ]),
  // The highest effort that the user chose for one requirement, none until then (JSON of
  // `AgentEffortLimit`).
  "15_requirement_effort_limit": statements([
    `ALTER TABLE requirements ADD COLUMN effort_limit TEXT`,
  ]),
  // The numbers that people use, `REQ-3` and `TASK-12`: old rows get theirs by age (ids sort by time).
  "16_work_numbers": statements([
    `ALTER TABLE requirements ADD COLUMN number INTEGER NOT NULL DEFAULT 0`,
    `UPDATE requirements SET number = (SELECT count(*) FROM requirements older
      WHERE older.project_id = requirements.project_id AND older.id <= requirements.id)`,
    `CREATE UNIQUE INDEX requirements_number ON requirements (project_id, number)`,
    `ALTER TABLE tasks ADD COLUMN number INTEGER NOT NULL DEFAULT 0`,
    `UPDATE tasks SET number = (SELECT count(*) FROM tasks older
      WHERE older.project_id = tasks.project_id AND older.id <= tasks.id)`,
    `CREATE UNIQUE INDEX tasks_number ON tasks (project_id, number)`,
  ]),
  // The attempts from before the user's last retry do not count toward the limit of attempts.
  "17_attempts_before_last_retry": statements([
    `ALTER TABLE tasks ADD COLUMN attempts_before_last_retry INTEGER NOT NULL DEFAULT 0`,
  ]),
  // Only attempts that failed with an error of the agent count toward the limit of attempts.
  "18_failed_attempts": statements([
    `ALTER TABLE tasks ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0`,
  ]),
  // The model and effort of each agent session (JSON of `ModelInUse`), not known for older rows.
  "19_agent_run_model": statements([`ALTER TABLE agent_runs ADD COLUMN model_in_use TEXT`]),
  // The commands that the user confirmed for each project (JSON of `ProjectCommands`), no row until then.
  "20_project_commands": statements([
    `CREATE TABLE project_commands (
      project TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
      commands TEXT NOT NULL
    ) STRICT`,
  ]),
  // Auto is the default model choice (cost plan step 4). Agents with the agent's own choice get it
  // too: that was the default, and the row cannot tell a chosen value from the default. The user
  // can choose the agent's own choice again in Settings.
  "21_agent_model_auto": statements([
    `UPDATE agents SET model_settings = json_set(model_settings, '$.modelChoice', json('{"_tag":"Auto"}'))
      WHERE json_extract(model_settings, '$.modelChoice._tag') = 'AgentsOwnChoice'`,
  ]),
  // The agent session that the next reply in a requirement chat continues (JSON of `ResumableSession`).
  "22_requirement_chat_sessions": statements([
    `CREATE TABLE requirement_chat_sessions (
      project_id TEXT NOT NULL,
      requirement_id TEXT NOT NULL,
      agent TEXT NOT NULL,
      session TEXT NOT NULL,
      PRIMARY KEY (project_id, requirement_id),
      FOREIGN KEY (project_id, requirement_id) REFERENCES requirements (project_id, id)
        ON DELETE CASCADE
    ) STRICT`,
  ]),
  // The last models and plan limits that each agent gave (JSON of `AgentModelOffer` and
  // `PlanLimits`), so that a screen has them while the daemon asks the agent again.
  "23_saved_agent_facts": statements([
    `CREATE TABLE saved_agent_facts (
      agent_id TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('model_offer', 'plan_limits')),
      value TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      PRIMARY KEY (agent_id, kind)
    ) STRICT`,
  ]),
  // The command that the user confirmed to start each project's app, no row until then. Apart from
  // `project_commands`: a yes to the Run button is no yes to the install and checks of the tasks.
  "24_app_run_commands": statements([
    `CREATE TABLE app_run_commands (
      project TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
      command TEXT NOT NULL
    ) STRICT`,
  ]),
  // The model that the user chose for one requirement, none until then (JSON of `AgentModelChoice`).
  "25_requirement_model_choice": statements([
    `ALTER TABLE requirements ADD COLUMN model_choice TEXT`,
  ]),
  // The chat with each project. `position` is the order of the messages; `content` is JSON of
  // `ProjectChatContent`, and `kind` its tag, to find the last message that waits for a reply.
  "26_project_chat": statements([
    `CREATE TABLE project_chat_messages (
      position INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      content TEXT NOT NULL,
      at TEXT NOT NULL
    ) STRICT`,
    `CREATE INDEX project_chat_messages_of_project ON project_chat_messages (project_id, position)`,
    // The agent session that the next reply continues (JSON of `ProjectChatSession`).
    `CREATE TABLE project_chat_sessions (
      project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
      session TEXT NOT NULL
    ) STRICT`,
  ]),
}
