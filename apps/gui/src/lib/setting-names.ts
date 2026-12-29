import type { SettingKey } from "@agent-os/domain"

/** Each setting by the name that the user knows it by. */
export const SETTING_NAMES: Readonly<Record<SettingKey, string>> = {
  "execution.parallel": "Agents at once",
  "execution.leaseSeconds": "Seconds that a claim on a task lasts",
  "execution.heartbeatSeconds": "Seconds between two signs of life of a task",
  "execution.attemptTokenLimit": "Most tokens for one try of a task",
  "review.merge": "Who merges",
  "review.pollSeconds": "Seconds between two checks of pull requests",
  "alerts.desktop": "Desktop alerts",
  "log.keptForMinutes": "Keep logs for",
}
