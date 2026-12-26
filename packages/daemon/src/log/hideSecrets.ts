const HIDDEN = "[hidden]"

const SECRET_NAME =
  /(?:token|password|passwd|passphrase|secret|(?:api|access|private|secret|signing|encryption)[-_]?key)/
    .source

/** token=…, "password": "…", and the same in JSON inside JSON: \"token\":\"…\" */
const FIELD_WITH_A_SECRET = new RegExp(
  String.raw`((?:${SECRET_NAME}|authorization)\\*["']?\s*[:=]\s*)(?!\\*["']?(?:bearer|basic|token) )(\\+"[^"\\]*|"(?:[^"\\]|\\.)*"|'[^']*'|[^\s,;&)}]+)`,
  "gi",
)

/** --admin-password … */
const FLAG_WITH_A_SECRET = new RegExp(
  String.raw`(--[\w-]{0,40}?${SECRET_NAME}\s+)("[^"]*"|'[^']*'|\S+)`,
  "gi",
)

/** Each rule replaces the secret and keeps the words around it. */
const SECRET_RULES: ReadonlyArray<readonly [pattern: RegExp, replacement: string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN],
  // The user and password in an address: https://user:password@host
  [/(:\/\/)[^\s/@]+@/g, `$1${HIDDEN}@`],
  // The one-time code of a sign-in link
  [/(#code=)[^\s"']+/g, `$1${HIDDEN}`],
  [/\b(bearer|basic|token) +[\w.~+/=-]{16,}/gi, `$1 ${HIDDEN}`],
  [FIELD_WITH_A_SECRET, `$1${HIDDEN}`],
  [FLAG_WITH_A_SECRET, `$1${HIDDEN}`],
  // Tokens that their maker marks with a prefix: GitHub, GitLab, OpenAI and Anthropic, AWS, Slack
  [
    /\b(?:gh[opsur]_\w{16,}|github_pat_\w{16,}|glpat-[\w-]{16,}|sk-[\w-]{16,}|AKIA[A-Z0-9]{16}|xox[a-z]-[\w-]{10,})/g,
    HIDDEN,
  ],
  // JSON Web Tokens
  [/\beyJ[\w-]{8,1000}\.[\w-]+\.[\w-]*/g, HIDDEN],
]

/**
 * The text with every known form of a secret hidden. Our own errors hold no secret; this is the
 * second guard, for the text of other programs (an agent, git, Docker) that an error repeats.
 */
export const hideSecrets = (text: string): string =>
  SECRET_RULES.reduce((shown, [pattern, replacement]) => shown.replace(pattern, replacement), text)
