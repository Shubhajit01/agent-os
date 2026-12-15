import type { ProjectId } from "@agent-os/domain"
import { Context, type DateTime, type Effect } from "effect"
import type { BackupError, BackupNotFound } from "./Errors.ts"

/**
 * A copy of a project's `state.sqlite` outside the clone, in `~/.agent-os/backups/<project>/`
 * (owner decision, docs/core-state.md), so a deleted clone does not take the task history with
 * it. Taken daily and before each migration; a consistent SQLite backup, made while the daemon
 * runs. The newest 7 copies are kept.
 */
export class Backup extends Context.Service<
  Backup,
  {
    /** Returns when the copy was taken. */
    readonly backup: (project: ProjectId) => Effect.Effect<DateTime.Utc, BackupError>
    /**
     * Replaces `state.sqlite` with the newest copy. The current file is kept next to it as
     * `state.sqlite.before-restore`, never deleted. The caller runs `Reconciler.reconcile`
     * after it, to find PRs made after the copy.
     */
    readonly restore: (
      project: ProjectId,
    ) => Effect.Effect<DateTime.Utc, BackupNotFound | BackupError>
  }
>()("@agent-os/daemon/state/Backup") {}
