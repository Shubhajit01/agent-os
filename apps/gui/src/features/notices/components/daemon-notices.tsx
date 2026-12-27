import { NoticeRegion } from "@/ui/notice-region.tsx"
import { createDaemonNotices } from "../stores/daemon-notices.ts"

/** The notices of what the daemon did, on every page. */
export function DaemonNotices() {
  const queue = createDaemonNotices()
  return <NoticeRegion queue={queue} />
}
