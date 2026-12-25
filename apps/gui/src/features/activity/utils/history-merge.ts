import { DateTime } from "effect"

/** What one project loaded: its rows, and where its loaded history ends when more is older. */
export interface LoadedProjectHistory<Row> {
  readonly rows: ReadonlyArray<Row>
  readonly oldestLoadedAtWhenMoreIsOlder?: DateTime.Utc
}

/**
 * Every project's rows, newest first, with no gap: below the newest point where some project
 * stopped loading, that project's rows are missing, so the list stops there.
 */
export const mergeRowsWithNoGap = <Row>(
  projects: ReadonlyArray<LoadedProjectHistory<Row>>,
  atOf: (row: Row) => DateTime.Utc,
): ReadonlyArray<Row> => {
  const cutoffs = projects.flatMap((project) =>
    project.oldestLoadedAtWhenMoreIsOlder === undefined
      ? []
      : [DateTime.toEpochMillis(project.oldestLoadedAtWhenMoreIsOlder)],
  )
  const cutoff = cutoffs.length === 0 ? Number.NEGATIVE_INFINITY : Math.max(...cutoffs)
  return projects
    .flatMap((project) => project.rows)
    .filter((row) => DateTime.toEpochMillis(atOf(row)) >= cutoff)
    .sort((a, b) => DateTime.toEpochMillis(atOf(b)) - DateTime.toEpochMillis(atOf(a)))
}
