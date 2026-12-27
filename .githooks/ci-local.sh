#!/bin/sh
# The CI checks of .github/workflows/ci.yml, on this machine, as parallel jobs.
# Run: bun run ci. The pre-push hook runs it too. Keep the groups the same as in ci.yml.
set -u
cd "$(git rev-parse --show-toplevel)" || exit 1
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
ignore="--path-ignore-patterns=apps/cli/src/Cli*.test.ts --path-ignore-patterns=**/GiteaLocalForgeContainer.test.ts --path-ignore-patterns=apps/gui/e2e/**"

# job <name> <command...>: starts the command in the background, output in $logs/<name>.
jobs_started=""
job() {
  name=$1
  shift
  ("$@" >"$logs/$name" 2>&1; echo $? >"$logs/$name.exit") &
  jobs_started="$jobs_started $name"
}

set -f # the ignore patterns are for bun test, not for the shell
job lint bun run lint
job typecheck bun run typecheck
job effect-lint bun run effect-lint
job "test-cli-setup" bun test apps/cli/src/CliSetup.test.ts
job "test-cli-projects" bun test apps/cli/src/CliProjects.test.ts
job "test-cli-agents" bun test apps/cli/src/CliRefine.test.ts apps/cli/src/CliAgents.test.ts
job "test-forge-docker" bun test packages/daemon/src/forge/live/GiteaLocalForgeContainer.test.ts
job "test-gui-browser" bun test apps/gui/e2e
# shellcheck disable=SC2086 # $ignore is three flags
job "test-unit-1" bun test --shard=1/2 $ignore
# shellcheck disable=SC2086
job "test-unit-2" bun test --shard=2/2 $ignore
set +f
wait

failed=""
for name in $jobs_started; do
  if [ "$(cat "$logs/$name.exit")" = 0 ]; then
    echo "ok    $name"
  else
    echo "FAIL  $name"
    failed="$failed $name"
  fi
done
for name in $failed; do
  printf '\n===== %s =====\n' "$name"
  tail -n 60 "$logs/$name"
done
[ -z "$failed" ] || exit 1
# The merge command reads this file: it merges only a commit that passed here.
if [ -z "$(git status --porcelain)" ]; then
  git rev-parse HEAD >>"$(git rev-parse --git-common-dir)/agent-os-checked-commits"
else
  echo "Not recorded as checked: the checkout has uncommitted files."
fi
