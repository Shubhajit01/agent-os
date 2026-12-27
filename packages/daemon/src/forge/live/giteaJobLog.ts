import { lastLinesOfOutput } from "@agent-os/domain"

/** The link of a status that a Gitea Actions job made: `/owner/repo/actions/runs/12/jobs/34`. */
const JOB_LINK = /\/actions\/runs\/(\d+)\/jobs\/(\d+)$/

export type LinkedJob = { readonly runId: string; readonly jobId: string }

export const jobOfTargetUrl = (targetUrl: string): LinkedJob | undefined => {
  const [, runId, jobId] = JOB_LINK.exec(targetUrl) ?? []
  return runId === undefined || jobId === undefined ? undefined : { runId, jobId }
}

/** The time that Gitea writes before each line: `2026-12-27T18:00:00.0000000Z `. */
const TIME_OF_LINE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z /

/** The end of a job log as the agent needs it: no times and no terminal colors. */
export const lastLinesOfJobLog = (log: string): string =>
  lastLinesOfOutput(log)
    .split("\n")
    .map((line) => line.replace(TIME_OF_LINE, ""))
    .join("\n")
