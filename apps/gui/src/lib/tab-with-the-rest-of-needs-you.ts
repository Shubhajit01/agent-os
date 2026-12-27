import type { ProjectTab } from "@/lib/screen-paths.ts"

/**
 * The tab that "Show N more" on a project's Home opens. The tool calls come first on Home, so the
 * hidden rest holds a requirement whenever there is one: then the Requirements tab, else the
 * Permissions tab, where the tool calls are answered.
 */
export const tabWithTheRestOfNeedsYou = (counts: {
  readonly toolCalls: number
  readonly requirements: number
}): ProjectTab => (counts.requirements === 0 ? "permissions" : "requirements")
