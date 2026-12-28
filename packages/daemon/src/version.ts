/** Set by `apps/cli/scripts/buildBinary.ts` when it builds a release binary. */
declare const AGENT_OS_BUILD_VERSION: string | undefined

/** The daemon version, shown by `agent-os status`. A run from source is "0.0.0". */
export const VERSION = typeof AGENT_OS_BUILD_VERSION === "string" ? AGENT_OS_BUILD_VERSION : "0.0.0"
