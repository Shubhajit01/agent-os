import { Schema } from "effect"
import type { AgentAccess } from "./Agent.ts"
import { PermissionRequestId, PermissionRuleId, ProjectId, TaskId } from "./Ids.ts"

// What agents may do in a project (docs/plans/local-gui.md, "Permissions (PR 8)"). Agent OS
// answers each tool call of an agent in code; the agent never decides for itself.

/**
 * How much a project's agents may do without the user. One level for each project; `Balanced`
 * when the user has not picked one.
 * - `Careful`: as `Balanced`, but no PR merges on its own: the user merges each one.
 * - `Balanced`: locking a requirement is the user's approval; a PR merges when the checks pass.
 * - `HandsOff`: as `Balanced`, and network access (`fetch`) needs no question.
 */
export const AutonomyLevel = Schema.Literals(["Careful", "Balanced", "HandsOff"])
export type AutonomyLevel = typeof AutonomyLevel.Type

export const DEFAULT_AUTONOMY_LEVEL: AutonomyLevel = "Balanced"

/**
 * One tool call that an agent asks to make, as Agent OS sees it. `toolKind` is the ACP `ToolKind`
 * (`read`, `edit`, `execute`, `fetch`, ...; `other` when the agent gives none). `subject` is what
 * a rule matches: the command for `execute`, the URL for `fetch`, the path for a file tool, else
 * the title.
 */
export const RequestedToolCall = Schema.Struct({
  toolKind: Schema.String,
  title: Schema.String,
  subject: Schema.String,
})
export type RequestedToolCall = typeof RequestedToolCall.Type

/** Where a rule applies: every attempt in the project, or only the attempts of one task. */
export const PermissionRuleScope = Schema.Union([
  Schema.TaggedStruct("WholeProject", {}),
  Schema.TaggedStruct("OneTask", { task: TaskId }),
])
export type PermissionRuleScope = typeof PermissionRuleScope.Type

/**
 * A rule the user gave, from an answer to a waiting request. It matches a tool call of the same
 * `toolKind` whose `subject` matches `subjectPattern`, where `*` stands for any text.
 */
export const PermissionRule = Schema.Struct({
  id: PermissionRuleId,
  project: ProjectId,
  verdict: Schema.Literals(["allow", "deny"]),
  toolKind: Schema.String,
  subjectPattern: Schema.String,
  scope: PermissionRuleScope,
  givenAt: Schema.DateTimeUtcFromString,
})
export type PermissionRule = typeof PermissionRule.Type

/** A tool call of a task attempt that waits for the user's answer. The agent waits too. */
export const PermissionRequest = Schema.Struct({
  id: PermissionRequestId,
  project: ProjectId,
  task: TaskId,
  attempt: Schema.Int,
  toolCall: RequestedToolCall,
  askedAt: Schema.DateTimeUtcFromString,
})
export type PermissionRequest = typeof PermissionRequest.Type

/**
 * The user's answer to a waiting request. `...ForTask` and `...Always` also save a rule (scope
 * `OneTask` or `WholeProject`) for the same tool kind and the exact subject.
 */
export const PermissionAnswer = Schema.Literals([
  "AllowOnce",
  "AllowForTask",
  "AllowAlways",
  "DenyOnce",
  "DenyAlways",
])
export type PermissionAnswer = typeof PermissionAnswer.Type

/** The Permissions screen of one project: its level, the requests that wait, the rules. */
export const PermissionOverview = Schema.Struct({
  project: ProjectId,
  autonomy: AutonomyLevel,
  waitingRequests: Schema.Array(PermissionRequest),
  rules: Schema.Array(PermissionRule),
})
export type PermissionOverview = typeof PermissionOverview.Type

/** What Agent OS answers to one tool call, before it asks the user. */
export type ToolCallVerdict =
  { readonly _tag: "Allowed" } | { readonly _tag: "Denied" } | { readonly _tag: "AskTheUser" }

/** ACP tool kinds every session may use: reading and thinking. */
const KINDS_EVERY_SESSION_MAY_USE: ReadonlySet<string> = new Set(["read", "search", "think"])
/** ACP tool kinds a `workspace-write` session may use on top: work in its own worktree. */
const KINDS_A_WORKTREE_SESSION_MAY_USE: ReadonlySet<string> = new Set([
  "edit",
  "delete",
  "move",
  "execute",
])

const subjectMatchesPattern = (subject: string, pattern: string): boolean => {
  const escaped = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
  return new RegExp(`^${escaped.join(".*")}$`, "s").test(subject)
}

const ruleAppliesToCall = (
  rule: PermissionRule,
  task: TaskId | undefined,
  toolCall: RequestedToolCall,
): boolean =>
  rule.toolKind === toolCall.toolKind &&
  (rule.scope._tag === "WholeProject" || rule.scope.task === task) &&
  subjectMatchesPattern(toolCall.subject, rule.subjectPattern)

/**
 * The one rule for each tool call (docs/plans/local-gui.md, "Permissions (PR 8)"):
 * 1. A `read-only` session (chat, planning) gets only reading and thinking. Never a question.
 * 2. A rule the user gave decides next; a `deny` rule wins over an `allow` rule.
 * 3. Reading, thinking and work in the worktree are allowed.
 * 4. `HandsOff` allows network access (`fetch`).
 * 5. Anything else waits for the user.
 */
export const decideToolCall = (input: {
  readonly access: AgentAccess
  readonly autonomy: AutonomyLevel
  readonly rules: ReadonlyArray<PermissionRule>
  /** The task of the attempt; none for a chat or planning session. */
  readonly task: TaskId | undefined
  readonly toolCall: RequestedToolCall
}): ToolCallVerdict => {
  const { access, autonomy, rules, task, toolCall } = input
  const kind = toolCall.toolKind
  if (access === "read-only") {
    return KINDS_EVERY_SESSION_MAY_USE.has(kind) ? { _tag: "Allowed" } : { _tag: "Denied" }
  }
  const matchingRules = rules.filter((rule) => ruleAppliesToCall(rule, task, toolCall))
  if (matchingRules.some((rule) => rule.verdict === "deny")) return { _tag: "Denied" }
  if (matchingRules.length > 0) return { _tag: "Allowed" }
  if (KINDS_EVERY_SESSION_MAY_USE.has(kind) || KINDS_A_WORKTREE_SESSION_MAY_USE.has(kind)) {
    return { _tag: "Allowed" }
  }
  if (autonomy === "HandsOff" && kind === "fetch") return { _tag: "Allowed" }
  return { _tag: "AskTheUser" }
}
