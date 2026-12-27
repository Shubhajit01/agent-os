import type { ProjectTab } from "@/lib/screen-paths.ts"

/**
 * The tab that "Show N more" on a project's Home opens. The tool calls come first on Home, so the
 * hidden rest holds a requirement whenever one waits: then the Requirements tab, else the
 * Permissions tab, where the tool calls are answered.
 */
export const tabWithTheRestOfNeedsYou = (requirementsThatWait: number): ProjectTab =>
  requirementsThatWait === 0 ? "permissions" : "requirements"
