import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { useLocation } from "@solidjs/router"
import { Effect, Fiber, Stream } from "effect"
import { createEffect, onSettled, untrack } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { createNoticeQueue, type NoticeQueue } from "@/ui/notice-region.tsx"
import { loadNamesInNotice } from "../api/names-in-notice.ts"
import {
  type NoticeSubject,
  noticeOf,
  noticeSubjectOfEvent,
  pageShowsSubject,
} from "../utils/notice-of-event.ts"

/**
 * Notices of what the daemon did while the user looks at another page: tasks are planned, planning
 * failed, an error paused a project, a task failed. None when the open page shows it already. A
 * notice closes when the user opens that page, or when the project works again.
 */
export function createDaemonNotices(): NoticeQueue {
  const daemon = useDaemonClient()
  const location = useLocation()
  const queue = createNoticeQueue()
  const pausedProjects = new Set<ProjectId>()

  const subjectsOnScreen = new Map<string, NoticeSubject>()

  const closeNoticesThat = (isOld: (subject: NoticeSubject) => boolean) => {
    for (const [id, subject] of subjectsOnScreen) {
      if (!isOld(subject)) continue
      queue.close(id)
      subjectsOnScreen.delete(id)
    }
  }

  const followPauseOfProject = (event: DaemonEvent) => {
    if (event._tag !== "SchedulerStatusChanged") return
    if (event.status.paused) {
      pausedProjects.add(event.project)
      return
    }
    pausedProjects.delete(event.project)
    closeNoticesThat(
      (subject) => subject._tag === "WorkPausedByError" && subject.project === event.project,
    )
  }

  const showNoticeOf = (subject: NoticeSubject) =>
    loadNamesInNotice(daemon, subject.project).pipe(
      Effect.flatMap((names) =>
        Effect.sync(() => subjectsOnScreen.set(queue.show(noticeOf(subject, names)), subject)),
      ),
      Effect.ignore,
    )

  const noticeEvent = (event: DaemonEvent) =>
    Effect.suspend(() => {
      const projectWasPaused =
        event._tag === "SchedulerStatusChanged" && pausedProjects.has(event.project)
      const subject = noticeSubjectOfEvent(event, projectWasPaused)
      followPauseOfProject(event)
      return subject === undefined ||
        pageShowsSubject(
          untrack(() => location.pathname),
          subject,
        )
        ? Effect.void
        : showNoticeOf(subject)
    })

  createEffect(
    () => location.pathname,
    (path) => closeNoticesThat((subject) => pageShowsSubject(path, subject)),
  )
  onSettled(() => {
    const watching = Effect.runFork(Stream.runForEach(daemon["daemon.watch"](), noticeEvent))
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
      queue.closeAll()
    }
  })
  return queue
}
