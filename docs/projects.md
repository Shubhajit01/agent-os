# Projects

In a git repo, `agent-os init` registers the repo as a project on this device and connects it to the
forge. The forge gets a repo with the same commits, and Agent OS pushes to it and
fetches from it by its URL. Your repo gets no git remote.
Later work opens PRs there. There are no forge issues ([state.md](state.md)).

## What the user does

| Command                             | RPC                                           | What happens                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent-os init`                     | `project.init`                                | New forge repo named after the folder, push current branch.                                                                                                       |
| `agent-os init --name <name>`       | `project.init`                                | Same, with another project and repo name.                                                                                                                         |
| `agent-os init --forge-repo <name>` | `project.init`                                | Use a forge repo that exists (owned by the token user). Push is never forced.                                                                                     |
| `agent-os init --yes`               | `project.init`                                | For scripts: if the name is taken, take the suggested free name, no prompt.                                                                                       |
| `agent-os init` again               | `project.init`                                | Finished: shows the project. Stopped half way: goes on from where it stopped.                                                                                     |
| `agent-os projects`                 | `project.list`                                | ID, name, path, forge repo, status (`missing` if the repo moved).                                                                                                 |
| `agent-os projects forget <id>`     | `project.forget`                              | Deletes the project record and its Core state. The repo and forge repo stay.                                                                                      |
| GUI: the open folder of the picker  | `project.folderUse`                           | What init would do with it: use the repository, make it one, or why not (inside a repository, already a project, holds repositories, too many files). Reads only. |
| GUI: Add a project (sidebar +)      | `project.init`                                | Same as `agent-os init --name <name>` on the picked folder, plus `appearance` and `makeRepositoryAndFirstCommitIfMissing`.                                        |
| GUI: pick an icon and a color       | `project.setAppearance`                       | Saves them in the record (`appearance`, JSON). The sidebar shows them.                                                                                            |
| GUI: install command and checks     | `project.commands`, `project.confirmCommands` | The commands that Agent OS runs for each task, after your yes ([execution.md](execution.md), D13).                                                                |
| A task merges; the Tasks tab opens  | `project.getMergedCode`                       | Moves your open branch forward to the merged code (below), or says why it could not.                                                                              |

`project.init`, `project.forget` and `project.setAppearance` each publish `ProjectListChanged` on
`daemon.watch` when they succeed, so an open GUI tab loads the project list again.

`init` works from any folder in the repo. It needs a connected forge (`agent-os forge setup`)
and at least one commit on a branch.

If the forge repo name is taken, the CLI asks for another name and shows a
free one as the default, such as `Forge repo agent-os/app exists. Name for the new repo
[app-2]:`. Enter takes the suggestion. With no terminal (a script), init fails and prints the
command to run: `agent-os init --name app-2`, or `--yes` to take the suggestion, or
`--forge-repo app` to use the existing repo. Nothing is written before the name is free. The GUI
puts the free name in the name field and says that the name is taken; the user adds again.

## Merged code in your folder

Agents work in their own work trees and merge on the forge. Each time a task merges, the daemon gets
the code into your folder (`getMergedCodeOfDoneTasksWhileTheDaemonRuns`), also with no GUI open. The
Tasks tab does the same when it opens, when a task is done and when its window gets the focus again,
so it goes on after you fix what was in the way. `getMergedCode` fetches the base branch, then
compares your open branch with it:

| Your folder                                | What happens                                        | Status                                                                   |
| ------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------ |
| Has all merged code                        | Nothing                                             | `InFolder`                                                               |
| Only misses commits                        | `git merge --ff-only` (`Git.moveOpenBranchForward`) | `InFolder`, or `GitDidNotMoveFolder` with the reason                     |
| Has another branch open, or none           | Nothing                                             | `AnotherBranchIsOpen`: the page gives `git switch <base branch>`         |
| Has commits of its own and misses some too | Nothing                                             | `FolderHasItsOwnCommits`: the page gives `git merge agent-os/forge/main` |

Changes that you did not commit stay. If the merged code writes a file with such changes, or one that
git does not track or ignores (such as `.env`), nothing changes: `GitDidNotMoveFolder` names the files.
No git hook runs, because the merged code may have changed the hooks. A forge that does not answer in
2 minutes counts as down; the next task or the Tasks tab tries again.

## Run the app

The user presses **Run** in the top right of a project's page, and the project's own app starts in
their folder, such as `bun run dev`. No agent and no model: code finds the command.

```mermaid
stateDiagram-v2
  [*] --> NoAppRunCommandFound: the files name no command (no Run button)
  NoAppRunCommandFound --> WaitingForUserToConfirm: a file that names one arrives
  NoAppRunCommandFound --> Confirmed: the user saves a command in Settings
  Confirmed --> NoAppRunCommandFound: Clear command, the files name none
  WaitingForUserToConfirm --> Confirmed: the user runs or saves a command
  Confirmed --> WaitingForUserToConfirm: Clear command
```

**Find.** `findAppRunCommandInFolder` reads the files on each ask until the user confirms. The first
match wins:

| Files in the user's folder                                | Command                                                        |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| `package.json` with a `dev`, `start` or `serve` script    | `<bun/pnpm/yarn/npm> run <script>`, manager from the lock file |
| `docker-compose.yml`, `compose.yaml` (and `.yaml`/`.yml`) | `docker compose up`                                            |
| `manage.py`                                               | `python manage.py runserver`                                   |
| `Cargo.toml`                                              | `cargo run`                                                    |
| `go.mod` and `main.go`                                    | `go run .`                                                     |
| `Makefile` with a `dev:` or `run:` target                 | `make dev` / `make run`                                        |

For `package.json` the command installs first, such as `bun install --frozen-lockfile && bun run dev`
(npm: `npm install --no-save`, because `npm ci` deletes `node_modules`): a project that started empty
has no packages in the user's folder yet.

**Confirm.** The command runs code of the project with no agent in between, so it runs only after the
user's yes (`AppRunCommands`, table `app_run_commands`, apart from the commands of the tasks). The
first press of Run opens a dialog with the command, which the user can change. Later presses run at
once. The Settings tab's "Run" line saves or clears it. With no command found, the user can type
one there, and Run shows.

**Run.** `AppRuns` starts the command in a shell in the user's folder, one run for each project.
Stop, forgetting the project and stopping Agent OS end it with every process it started. The last
16,000 characters of output stay in memory until the next start. The first local web address in the
output gives the "Open" button. `daemon.watch` sends `AppRunChanged` on each change, and
`MergedCodeInFolder` when the folder has the merged code, so that a command that a requirement added
shows the button.

## Where data lives

| Data           | Place                                                                                                      | Written by                       |
| -------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Project record | `projects` table of `~/.agent-os/agent-os.sqlite`: ID, repo path, name, forge repo, progress               | `ProjectRegistry`                |
| Commands       | `project_commands` table: the install command and the checks that you confirmed                            | `CommandsOfProjects`             |
| Project ID     | Git ref `refs/agent-os/projects/<id>` in the repo; `git log`, `git branch` and `git remote` do not show it | `Git.saveProjectId` (git itself) |
| Forge branches | Git refs `refs/agent-os/forge/<branch>` in the repo: copies of the branches that Agent OS fetched          | `Git.fetch` (git itself)         |
| Forge repo     | `<token user>/<name>` on the forge, private                                                                | `ForgeApi.createRepo`            |
| Token          | OS secret manager (see [forge.md](forge.md))                                                               | not written by init              |

The repo clone holds only those refs. A repo finds its record by its path, or, if the clone moved, by
the project ID in its git refs (the record then gets the new path). `projects forget` deletes
the record and the project's Core state rows in one transaction, so `init` again makes a new ID; `--forge-repo <name>` reuses the forge repo. The
Core state is in `~/.agent-os/agent-os.sqlite`.

### Why no git remote

An older version added a git remote `agent-os` to your repo. Then `git fetch --all`, and an editor that
fetches on its own, asked the forge too, and failed or asked for a password. A project also broke when
you removed the remote. At its start, the daemon removes that remote (only when its URL is the
project's forge repo) and saves the project ID in its place (`removeGitRemoteOfOlderAgentOs`).

## Secrets

- The token is never in the forge URL, `.git/config`, a command argument or the project record.
- `Git.push` gets `GitHttpAuth` from `ForgeApi.gitAuth` for one call. The git Layer gives it
  to git in environment variables (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0=http.extraHeader`),
  which only the same OS user can read, and only while git runs.
- Errors and logs show `<redacted>` (the password is `Redacted`).

## Services

| Service              | Interface                                                                                                     | Live Layer                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `Projects`           | `init`, `get`, `list`, `forget`, `setAppearance`, `getMergedCode`                                             | `ProjectsLive`: use case over the services below     |
| `ProjectRegistry`    | `save`, `forget`, `list`, `setAppearance` (`save` keeps it)                                                   | `ProjectRegistrySqlite`: `projects` table            |
| `CommandsOfProjects` | `stateOf`, `confirm`, `confirmedCommandsOf`                                                                   | `CommandsOfProjectsSqlite`: `project_commands` table |
| `Git`                | `repoRoot`, `makeRepositoryWithFirstCommit`, `currentBranch`, `saveProjectId`, `savedProjectIds`; `push` auth | `GitCli`: `git` via Effect `ChildProcessSpawner`     |
| `ForgeApi`           | `getRepo`, `createRepo`, `gitAuth`                                                                            | `GiteaForgeApi`: `@agent-os/gitea-client`            |
| `DeviceGuard`        | `allowWrite`                                                                                                  | see overview.md                                      |
| `IdGenerator`        | `make("project")`                                                                                             | see overview.md                                      |

Gitea calls to add to the `@agent-os/gitea-client` allowlist (`OPERATIONS`): `repoGet`,
`createCurrentUserRepo`. Both are in Gitea 1.26.4.

Errors (`project/Errors.ts`, plus the ones of the services it calls): `NotAGitRepo`,
`NoCommits`, `DetachedHead`, `ForgeRepoNameTaken`, `ProjectAlreadyInitialized`,
`StateError` (`state/`);
`PushRejected` (`git/`). The RPC edge maps each to `ApiError` with `code` = the tag, and the
CLI prints the next step, as for the forge.

## Init a new project

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant P as Projects
  participant S as Services
  participant F as Forge
  U->>CLI: agent-os init, in any folder of the repo
  CLI->>D: project.init path = absolute working folder
  D->>P: Projects.init
  P->>S: Git.repoRoot path
  alt makeRepositoryAndFirstCommitIfMissing (GUI), and path is inside another repo
    P-->>D: FolderInsideRepository (nothing written)
  else makeRepositoryAndFirstCommitIfMissing, and path is in no repo or its repo has no commit
    P->>S: Git.makeRepositoryWithFirstCommit
    Note over S: lists the files first, from a git folder in the temp folder: repos inside give FolderHoldsRepositories, more than FIRST_COMMIT_FILE_LIMIT gives FolderTooBigForFirstCommit (nothing written). Then git init on main, add (.gitignore followed, SECRET_FILE_PATTERNS left out), commit (never signed). Again after a stop: goes on.
  else not in a git work tree
    P-->>D: NotAGitRepo
  end
  P->>S: ProjectRegistry.list: record for this repo (by path, or by the project ID in its git refs)
  opt record found
    Note over P: go to flow 3b
  end
  P->>S: Git.headCommit, Git.currentBranch
  alt no commit, or HEAD detached
    P-->>D: NoCommits or DetachedHead, nothing written
  end
  P->>S: ForgeConnectionStore.get
  alt no forge
    P-->>D: ForgeNotConnected, nothing written
  end
  P->>F: ForgeApi.getRepo owner/name
  alt exists and no --forge-repo
    loop ForgeApi.getRepo name-2, name-3, ... until one is free
      P->>F: ForgeApi.getRepo
    end
    P-->>D: ForgeRepoNameTaken repo, webUrl, suggested; nothing written
    D-->>CLI: ForgeRepoNameTaken
    alt --yes
      CLI->>D: project.init path, name = suggested
    else terminal
      CLI-->>U: Forge repo owner/name exists. Name for the new repo [suggested]:
      U->>CLI: Enter, or another name
      CLI->>D: project.init path, name
    else no terminal
      CLI-->>U: error, and the command to run with --name, --yes or --forge-repo
    end
    Note over CLI,P: init starts again with the new name; a taken name asks again
  end
  P->>S: IdGenerator.make project
  P->>S: ProjectRegistry.save the projects table: id, repo, name, forge owner/name/branch
  opt repo absent
    P->>F: ForgeApi.createRepo name, private, default branch = current branch
  end
  P->>S: ProjectRegistry.save webUrl, cloneUrl
  P->>S: Git.saveProjectId
  P->>S: ForgeApi.gitAuth
  P->>F: Git.push cloneUrl, refs/heads/branch, never forced
  alt not a fast-forward
    P-->>D: PushRejected, nothing lost on either side
  end
  P->>S: ProjectRegistry.save pushedAt
  P-->>D: Project
  D-->>CLI: ProjectSummary
  CLI-->>U: Project prj_... at owner/name on the forge. Next: agent-os agent add claude
```

## Init again (finished, or stopped half way)

Each step saves its result in the project record before the next step, and each step is safe to
do twice. So `init` again finds the record and goes on.

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant P as Projects
  participant S as Services
  participant F as Forge
  U->>CLI: agent-os init, for example after the forge was down
  CLI->>D: project.init path
  D->>P: Projects.init
  P->>S: Git.repoRoot, ProjectRegistry.list: record with this repo path found
  opt none, and a project ID in its git refs matches a record whose repo folder is gone
    P->>S: ProjectRegistry.save with the new repo path (the clone moved)
  end
  alt pushedAt set
    P-->>D: Project as it is
  else not finished
    P->>S: ForgeConnectionStore.get
    P->>F: ForgeApi.getRepo: exists, so use it (the record chose it); absent, so createRepo
    P->>S: Git.saveProjectId
    P->>F: ForgeApi.gitAuth, Git.push
    P->>S: ProjectRegistry.save pushedAt
    P-->>D: Project
  end
  D-->>CLI: ProjectSummary
```

`--name` and `--forge-repo` on a project that has a record: if they differ from the record,
init fails with `ProjectAlreadyInitialized` and shows the saved values. It
never renames a project or moves it to another forge repo.

## List and forget projects

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant P as Projects
  participant S as Services
  U->>CLI: agent-os projects
  CLI->>D: project.list
  D->>P: Projects.list
  P->>S: ProjectRegistry.list: the projects table
  P-->>D: Project per record, status missing when the repo folder is gone
  D-->>CLI: ProjectSummary list
  CLI-->>U: table: id, name, path, forge repo, status
  U->>CLI: agent-os projects forget prj_...
  CLI->>D: project.forget id
  D->>P: Projects.forget
  P->>S: ProjectRegistry.forget id: one transaction, the record and its Core state rows (none: ProjectNotFound)
  D-->>CLI: ok
  CLI-->>U: Forgotten on this device, with its requirements, tasks and history.
```

## Behaviour rules

| Topic                    | Rule                                                                        |
| ------------------------ | --------------------------------------------------------------------------- |
| Git remotes              | None is added or changed, also not `origin`.                                |
| Forge repo name is taken | Ask for a name and suggest a free one. `--yes` and `--name` serve scripts.  |
| What init pushes         | The current branch only, never forced. It becomes the forge default branch. |
| Forge repo visibility    | Private.                                                                    |
| Repo with no commit      | Refused with `NoCommits`.                                                   |
| No forge connected       | Refused with `ForgeNotConnected` before any write.                          |
| Where the project ID is  | The `projects` table. The clone has the ID as a git ref.                    |
| Forge repo owner         | The token user (`agent-os` in managed mode).                                |
