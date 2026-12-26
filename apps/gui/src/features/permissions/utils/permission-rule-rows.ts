import type { AutonomyLevel, PermissionRule, TaskId } from "@agent-os/domain"
import { DateTime } from "effect"

/** A rule as the Permissions page shows it. */
export interface PermissionRuleRow {
  readonly rule: PermissionRule
  readonly whatItCovers: string
  readonly scope: string
  readonly givenOn: string
}

export interface PermissionRuleGroup {
  readonly name: "Allowed" | "Denied"
  readonly rows: ReadonlyArray<PermissionRuleRow>
}

const TOOL_KIND_WORDS: Readonly<Record<string, string>> = {
  fetch: "Network access",
  execute: "Run a command",
  edit: "Edit files",
  delete: "Delete files",
  move: "Move files",
  other: "Another tool",
}

/** The tool kind in words: "Network access" for `fetch`. */
export const toolKindInWords = (toolKind: string): string => TOOL_KIND_WORDS[toolKind] ?? toolKind

/** "Dec 21": the day a rule was given, in the user's time zone. */
export const shortDayOf = (at: DateTime.Utc): string =>
  new Date(DateTime.toEpochMillis(at)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })

const rowOfRule = (
  rule: PermissionRule,
  projectName: string,
  titleOfTask: (task: TaskId) => string,
): PermissionRuleRow => ({
  rule,
  whatItCovers: toolKindInWords(rule.toolKind),
  scope:
    rule.scope._tag === "WholeProject"
      ? `Always in ${projectName}`
      : `Task: ${titleOfTask(rule.scope.task)}`,
  givenOn: shortDayOf(rule.givenAt),
})

/** The rules in two groups, allowed first; a group with no rules is left out. */
export const groupPermissionRules = (
  rules: ReadonlyArray<PermissionRule>,
  projectName: string,
  titleOfTask: (task: TaskId) => string,
): ReadonlyArray<PermissionRuleGroup> => {
  const rowsWith = (verdict: PermissionRule["verdict"]) =>
    rules
      .filter((rule) => rule.verdict === verdict)
      .map((rule) => rowOfRule(rule, projectName, titleOfTask))
  return [
    { name: "Allowed" as const, rows: rowsWith("allow") },
    { name: "Denied" as const, rows: rowsWith("deny") },
  ].filter((group) => group.rows.length > 0)
}

/** The three levels in order, with what each one means. */
export const AUTONOMY_LEVEL_CHOICES: ReadonlyArray<{
  readonly level: AutonomyLevel
  readonly name: string
  readonly meaning: string
}> = [
  {
    level: "Careful",
    name: "Careful",
    meaning: "You approve the plan and each merge. Good for a new project.",
  },
  {
    level: "Balanced",
    name: "Balanced",
    meaning: "Locking is your approval. Code merges when the checks pass.",
  },
  {
    level: "HandsOff",
    name: "Hands-off",
    meaning: "Balanced, plus network access with no question.",
  },
]

/** What stays true at every level (docs/permissions.md). */
export const LIMITS_AT_EVERY_LEVEL: ReadonlyArray<string> = [
  "Agents write only in their own copy of the code, never in your folder.",
  "Chat and planning are read-only.",
  "The forge token goes out only through git, and only while the task runs.",
  "Locking a requirement is always yours.",
]
