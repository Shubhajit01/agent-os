import { Effect, Layer, Option, Path, Redacted, Stream } from "effect"
import { Base64 } from "effect/encoding"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { Git, GitError, type GitHttpAuth, PushRejected } from "../Git.ts"

export interface GitCliOptions {
  /** The git command. Default `git` on the PATH. Tests use a stand-in. */
  readonly git?: string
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

/** `!` lines of `git push --porcelain`: `!\t<from>:<to>\t[rejected] (reason)`. */
export const rejectedRefs = (stdout: string): ReadonlyArray<string> =>
  stdout
    .split("\n")
    .filter((l) => l.startsWith("!\t"))
    .map((l) => l.split("\t")[1]?.split(":").at(-1) ?? "")

/**
 * `Git` through the git CLI (Effect `ChildProcessSpawner`). Every call is `git -C <dir> ...`, so
 * the working folder of the daemon does not matter. Reads only, except: `addRemote` (repo
 * config), `addWorktree` and `removeWorktree`, and `push` (the remote). Never a forced push.
 */
export const makeGitCli = (options: GitCliOptions = {}) =>
  Layer.effect(
    Git,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const git = options.git ?? "git"
      const { resolve: resolvePath } = yield* Path.Path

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

      /** Exit 0: the value. Exit 1 (git's "not found" for these queries): None. Else GitError. */
      const optional = (dir: string, args: ReadonlyArray<string>) =>
        Effect.flatMap(run(dir, args), (r) =>
          r.code === 0
            ? Effect.succeed(Option.some(r.stdout.trim()))
            : r.code === 1
              ? Effect.succeed(Option.none<string>())
              : Effect.fail(fail(args, r)),
        )

      const lines = (s: string) => s.split("\n").filter((l) => l.length > 0)

      return Git.of({
        isRepo: (path) =>
          run(path, ["rev-parse", "--is-inside-work-tree"]).pipe(
            Effect.map((r) => r.code === 0 && r.stdout.trim() === "true"),
            Effect.orElseSucceed(() => false),
          ),

        repoRoot: (path) => {
          const args = ["rev-parse", "--show-toplevel"]
          return Effect.flatMap(run(path, args), (r) =>
            r.code === 0 && r.stdout.trim() !== ""
              ? Effect.succeed(Option.some(r.stdout.trim()))
              : r.code === 0 || NOT_A_REPO.test(r.stderr)
                ? // exit 0 with no output: inside .git, not a work tree
                  Effect.succeed(Option.none<string>())
                : Effect.fail(fail(args, r)),
          )
        },

        gitPath: (repo, name) => {
          const args = ["rev-parse", "--git-path", name]
          return Effect.flatMap(run(repo, args), (r) =>
            r.code === 0 && r.stdout.trim() !== ""
              ? // git prints the path relative to `repo` (the -C folder) unless it is absolute
                Effect.succeed(Option.some(resolvePath(repo, r.stdout.trim())))
              : NOT_A_REPO.test(r.stderr)
                ? Effect.succeed(Option.none<string>())
                : Effect.fail(fail(args, r)),
          )
        },

        headCommit: (repo) => optional(repo, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]),

        currentBranch: (repo) => optional(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"]),

        remoteUrl: (repo, name) => {
          const args = ["remote", "get-url", "--", name]
          return Effect.flatMap(run(repo, args), (r) =>
            r.code === 0
              ? Effect.succeed(Option.some(r.stdout.trim()))
              : NO_SUCH_REMOTE.test(r.stderr)
                ? Effect.succeed(Option.none<string>())
                : Effect.fail(fail(args, r)),
          )
        },

        addRemote: (repo, name, url) =>
          Effect.asVoid(must(repo, ["remote", "add", "--", name, url])),

        addWorktree: ({ repo, branch, from, path }) =>
          must(repo, ["worktree", "add", "-b", branch, "--", path, from]).pipe(
            Effect.as({ path, branch }),
          ),

        removeWorktree: (repo, path) =>
          Effect.asVoid(must(repo, ["worktree", "remove", "--", path])),

        commitsSince: (worktree, base) =>
          Effect.map(must(worktree, ["rev-list", "--reverse", `${base}..HEAD`]), lines),

        changedFiles: (worktree, base) =>
          Effect.map(must(worktree, ["diff", "--name-only", `${base}...HEAD`]), lines),

        push: ({ repo, remote, refspecs, auth }) =>
          Effect.gen(function* () {
            if (refspecs.some((r) => r.startsWith("+"))) {
              return yield* Effect.die(new Error("Git.push: a forced refspec is not allowed"))
            }
            const args = ["push", "--porcelain", "--", remote, ...refspecs]
            const r = yield* run(repo, args, auth === undefined ? {} : authEnv(auth))
            if (r.code === 0) return
            const rejected = rejectedRefs(r.stdout)
            if (rejected.length > 0) {
              return yield* new PushRejected({ remote, ref: rejected.join(", ") })
            }
            return yield* fail(["push", "--porcelain", "--", remote, ...refspecs], r)
          }),
      })
    }),
  )

/** `Git` with the `git` on the PATH. Needs `ChildProcessSpawner`. */
export const GitCli = makeGitCli()
