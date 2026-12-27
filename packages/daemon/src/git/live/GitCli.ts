import { Effect, FileSystem, Layer, Option, Redacted, Schedule, Stream } from "effect"
import { Base64 } from "effect/encoding"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import {
  ConflictNotResolved,
  FIRST_COMMIT_FILE_LIMIT,
  FilesInTheWay,
  FolderHoldsRepositories,
  FolderTooBigForFirstCommit,
  forgeBranchInRepository,
  Git,
  GitError,
  type GitHttpAuth,
  PushRejected,
  SECRET_FILE_PATTERNS,
} from "../Git.ts"

export interface GitCliOptions {
  /** The git command. Default `git` on the PATH. Tests use a stand-in. */
  readonly git?: string
  /** The most files a first commit takes. Default `FIRST_COMMIT_FILE_LIMIT`; tests use a small one. */
  readonly firstCommitFileLimit?: number
}

interface Run {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** Fixed for every call: no prompts, no pager, English messages (stderr is matched below). */
const BASE_ENV = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_PAGER: "cat",
  LC_ALL: "C",
}

/**
 * The forge credentials for one git call, as git config in the environment
 * (`GIT_CONFIG_COUNT`, git 2.31+). Not in the URL, an argument or `.git/config`. The value stays
 * `Redacted` until the spawner puts it in the child's environment.
 */
export const authEnv = (auth: GitHttpAuth): Record<string, string | Redacted.Redacted<string>> => ({
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "http.extraHeader",
  GIT_CONFIG_VALUE_0: Redacted.make(
    `Authorization: Basic ${Base64.encode(`${auth.username}:${Redacted.value(auth.password)}`)}`,
  ),
})

const NOT_A_REPO = /not a git repository|cannot change to/i
const NO_SUCH_REMOTE = /no such remote/i
const NOT_A_WORKTREE = /is not a working tree|is not a git repository|no such file/i
const REF_HELD_BY_ANOTHER_GIT_PROCESS = /cannot lock ref/i
const NO_SUCH_BRANCH = /branch '.*' not found/i

/**
 * All work trees of a repo share its refs, so two tasks, an agent and the user can move the same ref
 * at the same moment. Git then refuses all but one, and the next try works. About 3 seconds in all.
 */
const triesWhileRefIsHeld = {
  while: (error: GitError) => REF_HELD_BY_ANOTHER_GIT_PROCESS.test(error.stderr),
  schedule: Schedule.jittered(Schedule.exponential("50 millis")),
  times: 6,
}

/** The parts of `-z` output, without the empty last one. */
const nulList = (out: string): ReadonlyArray<string> => out.split("\0").filter((p) => p !== "")

const REFS_OF_AGENT_OS = "refs/agent-os/"
const REFS_OF_PROJECT_IDS = `${REFS_OF_AGENT_OS}projects/`
const refOfForgeBranch = (branch: string) => `refs/${forgeBranchInRepository(branch)}`

/** The files and folders that git lists, each after a tab, when a merge would overwrite them. */
export const filesThatMergeWouldOverwrite = (stderr: string): ReadonlyArray<string> =>
  /would be overwritten by merge|would lose untracked files/i.test(stderr)
    ? stderr.split("\n").flatMap((line) => (line.startsWith("\t") ? [line.slice(1)] : []))
    : []

const MOST_FILES_NAMED = 3

const filesInTheWay = (files: ReadonlyArray<string>) => {
  const named = files.slice(0, MOST_FILES_NAMED).join(", ")
  const others =
    files.length > MOST_FILES_NAMED ? ` and ${files.length - MOST_FILES_NAMED} more` : ""
  return new FilesInTheWay({
    files,
    reason: `The merged code would replace files that have changes you did not commit: ${named}${others}. Commit or move them.`,
  })
}

/** In `git diff --raw -z`, a path whose new mode is 160000 (a link to a commit) and whose old mode is not. */
export const pathsThatBecameLinks = (rawDiff: string): ReadonlyArray<string> => {
  const parts = rawDiff.split("\0")
  return parts.flatMap((part, index) => {
    const becameLink = /^:(?!160000)\d+ 160000 /.test(part)
    return becameLink ? [parts[index + 1] ?? ""] : []
  })
}

/** The `.gitignore` pattern that matches only this file of the work tree. */
const ignorePatternOf = (file: string) => `/${file.replace(/[\\*?[\]! #]/g, "\\$&")}`

/** A template such as `.env.example` has the name of a secret file, but holds no secret. */
const isTemplateOfSecrets = (file: string) => /\.(example|sample|template)$/.test(file)

/** `!` lines of `git push --porcelain`: `!\t<from>:<to>\t[rejected] (reason)`. */
export const rejectedRefs = (stdout: string): ReadonlyArray<string> =>
  stdout
    .split("\n")
    .filter((l) => l.startsWith("!\t"))
    .map((l) => l.split("\t")[1]?.split(":").at(-1) ?? "")

/**
 * `Git` through the git CLI (Effect `ChildProcessSpawner`). Every call is `git -C <dir> ...`, so
 * the working folder of the daemon does not matter. Reads only, except: `makeRepositoryWithFirstCommit`
 * (a new repo in a plain folder), `saveProjectId` and `deleteRefsOfAgentOs`
 * (`refs/agent-os/`), `removeRemote` (repo config), `mergeWithoutCommit` and `commitAllChanges` (the work tree's branch), `undoChangesNotStaged` (files of a work tree), `push` (the forge), `fetch` (`refs/agent-os/forge/`), `moveOpenBranchForward` (the open branch
 * and its files, when a task is merged), `deleteLocalCopiesOfBranch` and the work tree calls (`.git/worktrees`
 * and the branch of the work tree). Never a forced push.
 */
export const makeGitCli = (options: GitCliOptions = {}) =>
  Layer.effect(
    Git,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const firstCommitFileLimit = options.firstCommitFileLimit ?? FIRST_COMMIT_FILE_LIMIT
      const git = options.git ?? "git"

      const run = (
        dir: string,
        args: ReadonlyArray<string>,
        env: Record<string, string | Redacted.Redacted<string>> = {},
      ) => {
        const all = ["-C", dir, ...args]
        return Effect.gen(function* () {
          const proc = yield* spawner.spawn(
            ChildProcess.make(git, all, {
              stdin: "ignore",
              env: { ...BASE_ENV, ...env },
              extendEnv: true,
            }),
          )
          const [stdout, stderr, code] = yield* Effect.all(
            [
              Stream.mkString(Stream.decodeText(proc.stdout)),
              Stream.mkString(Stream.decodeText(proc.stderr)),
              proc.exitCode,
            ],
            { concurrency: "unbounded" },
          )
          return { code: Number(code), stdout, stderr: stderr.trim() } satisfies Run
        }).pipe(
          Effect.scoped,
          Effect.mapError(
            (e) =>
              new GitError({ command: `git ${args.join(" ")}`, exitCode: -1, stderr: e.message }),
          ),
        )
      }

      const fail = (args: ReadonlyArray<string>, r: Run) =>
        new GitError({ command: `git ${args.join(" ")}`, exitCode: r.code, stderr: r.stderr })

      /** Runs and fails with GitError when the exit code is not 0. Returns trimmed stdout. */
      const must = (dir: string, args: ReadonlyArray<string>) =>
        Effect.flatMap(run(dir, args), (r) =>
          r.code === 0 ? Effect.succeed(r.stdout.trim()) : Effect.fail(fail(args, r)),
        )

      /** Like `must`, but stdout as it is: `-z` output keeps a leading space of a path. */
      const mustRaw = (dir: string, args: ReadonlyArray<string>) =>
        Effect.flatMap(run(dir, args), (r) =>
          r.code === 0 ? Effect.succeed(r.stdout) : Effect.fail(fail(args, r)),
        )

      const refsUnder = (dir: string, prefix: string) =>
        Effect.map(must(dir, ["for-each-ref", "--format=%(refname)", prefix]), (out) =>
          out.split("\n").filter((ref) => ref !== ""),
        )

      /** Exit 0: the value. Exit 1 (git's "not found" for these queries): None. Else GitError. */
      const optional = (dir: string, args: ReadonlyArray<string>) =>
        Effect.flatMap(run(dir, args), (r) =>
          r.code === 0
            ? Effect.succeedSome(r.stdout.trim())
            : r.code === 1
              ? Effect.succeed(Option.none<string>())
              : Effect.fail(fail(args, r)),
        )

      const FIRST_COMMIT_MESSAGE = "First commit, made by Agent OS"
      const AGENT_OS_AS_AUTHOR = ["-c", "user.name=Agent OS", "-c", "user.email=agent-os@localhost"]
      const NEVER_SIGNED = ["-c", "commit.gpgsign=false"]
      const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"]
      const EVERY_FILE_BUT_SECRETS = [
        "--",
        ".",
        ...SECRET_FILE_PATTERNS.map((pattern) => `:(exclude,glob)**/${pattern}`),
      ]

      const hasGitIdentity = (folder: string) =>
        Effect.map(
          Effect.all([run(folder, ["config", "user.name"]), run(folder, ["config", "user.email"])]),
          ([name, email]) => name.code === 0 && email.code === 0,
        )

      const authorOfCommitsIn = (folder: string) =>
        Effect.map(hasGitIdentity(folder), (known) => (known ? [] : AGENT_OS_AS_AUTHOR))

      const mergeWasStarted = (worktree: string) =>
        Effect.map(
          optional(worktree, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]),
          Option.isSome,
        )

      const hasStagedChanges = (worktree: string) => {
        const args = ["diff", "--cached", "--quiet"]
        return Effect.flatMap(run(worktree, args), (r) =>
          r.code <= 1 ? Effect.succeed(r.code === 1) : Effect.fail(fail(args, r)),
        )
      }

      const trackedFilesDifferFromStaged = (worktree: string) => {
        const args = ["diff", "--quiet"]
        return Effect.flatMap(run(worktree, args), (r) =>
          r.code <= 1 ? Effect.succeed(r.code === 1) : Effect.fail(fail(args, r)),
        )
      }

      const undoChangesNotStaged: Git["Service"]["undoChangesNotStaged"] = ({
        worktree,
        newFilesToKeep,
      }) =>
        Effect.gen(function* () {
          // Asked first: in a repository with no file, `restore .` fails.
          if (yield* trackedFilesDifferFromStaged(worktree)) {
            yield* must(worktree, [...NO_HOOKS, "restore", "--worktree", "--", "."])
          }
          yield* must(worktree, [
            ...["clean", "--quiet", "-d", "--force", "--force"],
            ...newFilesToKeep.flatMap((file) => ["--exclude", ignorePatternOf(file)]),
          ])
        })

      const failWithRepositories = (worktree: string, repositories: ReadonlyArray<string>) =>
        repositories.length === 0
          ? Effect.void
          : Effect.fail(
              new FolderHoldsRepositories({
                folder: worktree,
                repositories,
                reason: `It holds other git repositories: ${repositories.join(", ")}. Their files cannot be committed.`,
              }),
            )

      const newFiles = (worktree: string) =>
        Effect.map(mustRaw(worktree, ["ls-files", "--others", "--exclude-standard", "-z"]), nulList)

      const failWhenNewFilesAreRepositories = (worktree: string) =>
        Effect.gen(function* () {
          const repositories = (yield* newFiles(worktree)).filter((file) => file.endsWith("/"))
          yield* failWithRepositories(
            worktree,
            repositories.map((file) => file.slice(0, -1)),
          )
        })

      /** What `list` gives against `HEAD` and, in a merge, also against the commit that is merged in. */
      const newAgainstEveryParent = (
        worktree: string,
        list: (commit: string) => Effect.Effect<ReadonlyArray<string>, GitError>,
      ) =>
        Effect.gen(function* () {
          const newAgainstHead = yield* list("HEAD")
          if (!(yield* mergeWasStarted(worktree))) return newAgainstHead
          const newAgainstMergedCommit = yield* list("MERGE_HEAD")
          return newAgainstHead.filter((file) => newAgainstMergedCommit.includes(file))
        })

      /** Git keeps a repository inside the work tree as a link to its commit, without the files. */
      const failWhenRepositoriesAreStaged = (worktree: string) =>
        Effect.flatMap(
          newAgainstEveryParent(worktree, (commit) =>
            Effect.map(
              mustRaw(worktree, ["diff", "--cached", "--raw", "--no-renames", "-z", commit]),
              pathsThatBecameLinks,
            ),
          ),
          (repositories) => failWithRepositories(worktree, repositories),
        )

      /** Of the files that had a conflict in this merge, the ones that still have its marks. */
      const failWhenConflictMarksAreLeft = (worktree: string) =>
        Effect.gen(function* () {
          const conflicts = nulList(
            yield* mustRaw(worktree, ["ls-files", "--resolve-undo", "-z"]),
          ).map((line) => line.slice(line.indexOf("\t") + 1))
          if (conflicts.length === 0) return
          const marked = yield* optional(worktree, [
            ...[
              "grep",
              "--basic-regexp",
              "--cached",
              "--files-with-matches",
              "-z",
              "-e",
              "^<<<<<<< ",
              "--",
            ],
            ...new Set(conflicts),
          ])
          if (Option.isNone(marked)) return
          const files = nulList(marked.value)
          return yield* new ConflictNotResolved({
            files,
            reason: `The merge conflict is not resolved in ${files.join(", ")}`,
          })
        })

      /** Staged files that `commit` does not have, and whose names look like secrets. */
      const stagedSecretsNotIn = (worktree: string, commit: string) =>
        Effect.map(
          mustRaw(worktree, [
            ...["diff", "--cached", "--name-only", "--diff-filter=A", "--no-renames", "-z"],
            ...[commit, "--", ...SECRET_FILE_PATTERNS.map((pattern) => `:(glob)**/${pattern}`)],
          ]),
          (out) => nulList(out).filter((file) => !isTemplateOfSecrets(file)),
        )

      const takeOutNewSecrets = (worktree: string) =>
        Effect.gen(function* () {
          const secrets = yield* newAgainstEveryParent(worktree, (commit) =>
            stagedSecretsNotIn(worktree, commit),
          )
          if (secrets.length > 0) {
            yield* must(worktree, ["rm", "--cached", "--force", "--quiet", "--", ...secrets])
          }
          return secrets
        })

      const commitAllChanges: Git["Service"]["commitAllChanges"] = ({ worktree, message }) =>
        Effect.gen(function* () {
          yield* failWhenNewFilesAreRepositories(worktree)
          yield* must(worktree, ["add", "--all"])
          yield* failWhenRepositoriesAreStaged(worktree)
          yield* failWhenConflictMarksAreLeft(worktree)
          const secretsLeftOut = yield* takeOutNewSecrets(worktree)
          if ((yield* hasStagedChanges(worktree)) || (yield* mergeWasStarted(worktree))) {
            yield* must(worktree, [
              ...(yield* authorOfCommitsIn(worktree)),
              ...NEVER_SIGNED,
              ...NO_HOOKS,
              "commit",
              "--quiet",
              "--message",
              message,
            ])
          }
          return { secretsLeftOut }
        })

      const mergeWithoutCommit: Git["Service"]["mergeWithoutCommit"] = ({ worktree, commit }) =>
        Effect.gen(function* () {
          const args = [
            ...(yield* authorOfCommitsIn(worktree)),
            ...[...NO_HOOKS, "-c", "rerere.enabled=false"],
            ...["merge", "--no-commit", "--no-ff", "--no-squash", "--no-verify-signatures"],
            commit,
          ]
          const merge = yield* run(worktree, args)
          const unmergedFiles = yield* mustRaw(worktree, [
            ...["diff", "--name-only", "--diff-filter=U", "-z"],
          ])
          const filesInConflict = nulList(unmergedFiles)
          if (merge.code !== 0 && filesInConflict.length === 0) return yield* fail(args, merge)
          return { filesInConflict }
        })

      /**
       * Up to `firstCommitFileLimit + 1` paths that the first commit would take, from a git
       * folder in the temp folder, so nothing is written in `folder`. A path that ends in `/` is a
       * repository inside the folder.
       */
      const listFilesForTheFirstCommit = (folder: string) =>
        Effect.scoped(
          Effect.gen(function* () {
            // biome-ignore lint/plugin/fs-write-via-guard: a scoped temp folder for a git index that never touches the user's folder
            const probe = yield* fs.makeTempDirectoryScoped({ prefix: "agent-os-first-commit-" })
            yield* must(probe, ["init", "--bare", "--quiet"])
            const lister = yield* spawner.spawn(
              ChildProcess.make(
                git,
                [
                  "-C",
                  folder,
                  "-c",
                  "core.quotePath=false",
                  `--git-dir=${probe}`,
                  `--work-tree=${folder}`,
                  "ls-files",
                  "--others",
                  "--exclude-standard",
                  ...EVERY_FILE_BUT_SECRETS,
                ],
                { stdin: "ignore", env: BASE_ENV, extendEnv: true },
              ),
            )
            return yield* lister.stdout.pipe(
              Stream.decodeText,
              Stream.splitLines,
              Stream.take(firstCommitFileLimit + 1),
              Stream.runCollect,
            )
          }),
        ).pipe(
          Effect.mapError(
            (e) =>
              new GitError({ command: "git ls-files --others", exitCode: -1, stderr: e.message }),
          ),
        )

      const checkFolderCanBecomeRepository = (folder: string) =>
        Effect.gen(function* () {
          const paths = Array.from(yield* listFilesForTheFirstCommit(folder))
          const repositories = paths
            .filter((listed) => listed.endsWith("/"))
            .map((listed) => listed.slice(0, -1))
          if (repositories.length > 0) {
            return yield* new FolderHoldsRepositories({
              folder,
              repositories,
              reason: `It holds other repositories (${repositories.slice(0, 3).join(", ")}). Add each of them as its own project.`,
            })
          }
          if (paths.length > firstCommitFileLimit) {
            return yield* new FolderTooBigForFirstCommit({
              folder,
              fileLimit: firstCommitFileLimit,
              reason: `It has more than ${firstCommitFileLimit.toLocaleString("en")} files. Choose a smaller folder, or add a .gitignore for the files to leave out.`,
            })
          }
        })

      const makeRepositoryWithFirstCommit = (folder: string) =>
        Effect.gen(function* () {
          yield* checkFolderCanBecomeRepository(folder)
          yield* must(folder, ["init", "--initial-branch=main"])
          yield* must(folder, ["add", "--all", ...EVERY_FILE_BUT_SECRETS])
          yield* must(folder, [
            ...(yield* authorOfCommitsIn(folder)),
            ...NEVER_SIGNED,
            "commit",
            "--allow-empty",
            "--no-verify",
            "--message",
            FIRST_COMMIT_MESSAGE,
          ])
        })

      return Git.of({
        checkFolderCanBecomeRepository,
        makeRepositoryWithFirstCommit,
        commitAllChanges,
        mergeWithoutCommit,
        mergeWasStarted,
        newFiles,
        undoChangesNotStaged,
        isRepo: (path) =>
          run(path, ["rev-parse", "--is-inside-work-tree"]).pipe(
            Effect.map((r) => r.code === 0 && r.stdout.trim() === "true"),
            Effect.orElseSucceed(() => false),
          ),

        repoRoot: (path) => {
          const args = ["rev-parse", "--show-toplevel"]
          return Effect.flatMap(run(path, args), (r) =>
            r.code === 0 && r.stdout.trim() !== ""
              ? Effect.succeedSome(r.stdout.trim())
              : r.code === 0 || NOT_A_REPO.test(r.stderr)
                ? // exit 0 with no output: inside .git, not a work tree
                  Effect.succeed(Option.none<string>())
                : Effect.fail(fail(args, r)),
          )
        },

        headCommit: (repo) => optional(repo, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]),

        currentBranch: (repo) => optional(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"]),

        remoteUrl: (repo, name) => {
          const args = ["remote", "get-url", "--", name]
          return Effect.flatMap(run(repo, args), (r) =>
            r.code === 0
              ? Effect.succeedSome(r.stdout.trim())
              : NO_SUCH_REMOTE.test(r.stderr)
                ? Effect.succeed(Option.none<string>())
                : Effect.fail(fail(args, r)),
          )
        },

        removeRemote: (repo, name) =>
          Effect.gen(function* () {
            const args = ["remote", "remove", "--", name]
            const r = yield* run(repo, args)
            if (r.code !== 0 && !NO_SUCH_REMOTE.test(r.stderr)) return yield* fail(args, r)
          }),

        saveProjectId: (repo, id) =>
          Effect.gen(function* () {
            const emptyFile = yield* must(repo, ["hash-object", "-w", "--stdin"])
            yield* must(repo, ["update-ref", `${REFS_OF_PROJECT_IDS}${id}`, emptyFile])
          }),

        savedProjectIds: (repo) =>
          Effect.map(refsUnder(repo, REFS_OF_PROJECT_IDS), (refs) =>
            refs.map((ref) => ref.slice(REFS_OF_PROJECT_IDS.length)),
          ),

        deleteRefsOfAgentOs: (repo) =>
          Effect.flatMap(refsUnder(repo, REFS_OF_AGENT_OS), (refs) =>
            Effect.forEach(refs, (ref) => must(repo, ["update-ref", "-d", ref]), { discard: true }),
          ),

        pruneWorktrees: (repo) => Effect.asVoid(must(repo, ["worktree", "prune"])),

        push: ({ repo, url, refspecs, auth, gitHooks }) =>
          Effect.gen(function* () {
            if (refspecs.some((r) => r.startsWith("+"))) {
              return yield* Effect.die(new Error("Git.push: a forced refspec is not allowed"))
            }
            const hooks = gitHooks === "Skip" ? NO_HOOKS : []
            const args = [...hooks, "push", "--porcelain", "--", url, ...refspecs]
            const r = yield* run(repo, args, auth === undefined ? {} : authEnv(auth))
            if (r.code === 0) return
            const rejected = rejectedRefs(r.stdout)
            if (rejected.length > 0) {
              return yield* new PushRejected({ url, ref: rejected.join(", ") })
            }
            return yield* fail(["push", "--porcelain", "--", url, ...refspecs], r)
          }),

        fetch: ({ repo, url, branch, auth }) =>
          Effect.gen(function* () {
            const copy = refOfForgeBranch(branch)
            const args = ["fetch", "--no-tags", "--", url, `+refs/heads/${branch}:${copy}`]
            const r = yield* run(repo, args, auth === undefined ? {} : authEnv(auth))
            if (r.code !== 0) return yield* fail(args, r)
            return yield* must(repo, ["rev-parse", "--verify", `${copy}^{commit}`])
          }).pipe(Effect.retry(triesWhileRefIsHeld)),

        addWorktree: ({ repo, path, branch, from }) =>
          Effect.asVoid(must(repo, ["worktree", "add", "-q", "-B", branch, path, from])),

        removeWorktree: (repo, path) =>
          Effect.gen(function* () {
            const args = ["worktree", "remove", "--force", "--force", path]
            const r = yield* run(repo, args)
            if (r.code !== 0 && !NOT_A_WORKTREE.test(r.stderr)) return yield* fail(args, r)
            yield* must(repo, ["worktree", "prune"])
          }),

        deleteLocalCopiesOfBranch: ({ repo, branch }) =>
          Effect.gen(function* () {
            const args = ["branch", "-D", "--", branch]
            const r = yield* run(repo, args)
            if (r.code !== 0 && !NO_SUCH_BRANCH.test(r.stderr)) return yield* fail(args, r)
            yield* must(repo, ["update-ref", "-d", refOfForgeBranch(branch)])
          }),

        isClean: (worktree) =>
          Effect.map(
            must(worktree, ["status", "--porcelain", "--untracked-files=all"]),
            (out) => out === "",
          ),

        diffNames: (worktree, base) =>
          Effect.map(
            mustRaw(worktree, ["diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"]),
            nulList,
          ),

        mergeBase: (repo, a, b) => must(repo, ["merge-base", a, b]),

        countCommitsApart: (repo, commit) =>
          Effect.map(
            must(repo, ["rev-list", "--left-right", "--count", `HEAD...${commit}`, "--"]),
            (out) => {
              const [onlyInHead = 0, onlyInCommit = 0] = out.split("\t").map(Number)
              return { onlyInHead, onlyInCommit }
            },
          ),

        moveOpenBranchForward: (repo, commit) =>
          Effect.gen(function* () {
            const args = [
              ...[...NO_HOOKS, "-c", "core.quotePath=false"],
              ...[
                "merge",
                "--ff-only",
                "--no-squash",
                "--no-autostash",
                "--no-overwrite-ignore",
                "--quiet",
              ],
              commit,
            ]
            const r = yield* run(repo, args)
            if (r.code === 0) return
            const files = filesThatMergeWouldOverwrite(r.stderr)
            return yield* files.length > 0 ? filesInTheWay(files) : fail(args, r)
          }),

        log: (worktree, base) =>
          Effect.map(
            mustRaw(worktree, [
              "log",
              "-z",
              "--reverse",
              "--format=%H%x1f%s",
              `${base}..HEAD`,
              "--",
            ]),
            (out) =>
              nulList(out).map((line) => {
                const [sha = "", subject = ""] = line.split("\x1f")
                return { sha, subject }
              }),
          ),

        remoteHead: ({ repo, url, branch, auth }) =>
          Effect.gen(function* () {
            const args = ["ls-remote", "--heads", "--", url, `refs/heads/${branch}`]
            const r = yield* run(repo, args, auth === undefined ? {} : authEnv(auth))
            if (r.code !== 0) return yield* fail(args, r)
            const sha = r.stdout.trim().split("\t")[0]
            return sha === undefined || sha === "" ? Option.none() : Option.some(sha)
          }),
      })
    }),
  )

/** `Git` with the `git` on the PATH. Needs `ChildProcessSpawner`. */
export const GitCli = makeGitCli()
