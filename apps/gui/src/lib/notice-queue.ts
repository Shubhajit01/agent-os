import { createContext, useContext } from "solid-js"
import type { NoticeQueue } from "@/ui/notice-region.tsx"

/** The notices at the top of every page. The app layout shows them. */
export const NoticeQueueContext = createContext<NoticeQueue>()

/** Only under `ConnectionGate`, which provides it. */
export const useNoticeQueue = (): NoticeQueue => useContext(NoticeQueueContext)
