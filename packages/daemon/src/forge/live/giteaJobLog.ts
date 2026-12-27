/** Each line starts with a time of 29 characters, so this holds more than `MAX_JOB_LOG_LINES`. */
export const MAX_JOB_LOG_BYTES = 16_000

/** The error is near the end: after it, the job only cleans up. */
const MAX_JOB_LOG_LINES = 80

/** The link of a status that a Gitea Actions job made: `/owner/repo/actions/runs/12/jobs/34`. */
const JOB_LINK = /\/actions\/runs\/(\d+)\/jobs\/(\d+)$/

export const jobOfTargetUrl = (
  targetUrl: string,
): { readonly runId: string; readonly jobId: string } | undefined => {
  const [, runId, jobId] = JOB_LINK.exec(targetUrl) ?? []
  return runId === undefined || jobId === undefined ? undefined : { runId, jobId }
}

/** The time that Gitea writes before each line: `2026-12-27T18:00:00.0000000Z `. */
const TIME_OF_LINE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z /

const TERMINAL_COLORS = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*m`, "g")

/** The end of a job log as the agent needs it: no times and no terminal colors. */
export const lastLinesOfJobLog = (log: string): string =>
  log
    .trimEnd()
    .split(/\r?\n/)
    .slice(-MAX_JOB_LOG_LINES)
    .map((line) => line.replace(TIME_OF_LINE, "").replace(TERMINAL_COLORS, ""))
    .join("\n")
