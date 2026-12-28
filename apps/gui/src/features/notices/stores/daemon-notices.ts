import type { DaemonEvent, ProjectId } from "@agent-os/domain"
import { useLocation } from "@solidjs/router"
import { Effect, Fiber, Stream } from "effect"
import { createEffect, onSettled, untrack } from "solid-js"
import { useDaemonClient } from "@/lib/daemon-client.ts"
import { useNoticeQueue } from "@/lib/notice-queue.ts"
import type { NoticeQueue } from "@/ui/notice-region.tsx"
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
  const queue = useNoticeQueue()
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

  const openPageShows = (subject: NoticeSubject) =>
    pageShowsSubject(
      untrack(() => location.pathname),
      subject,
    )

  const showNoticeUnlessPageShowsIt = (subject: NoticeSubject) =>
    loadNamesInNotice(daemon, subject.project).pipe(
      Effect.flatMap((names) =>
        Effect.sync(() => {
          if (openPageShows(subject)) return
          subjectsOnScreen.set(queue.show(noticeOf(subject, names)), subject)
        }),
      ),
      Effect.ignore,
    )

  const newsInEvent = (event: DaemonEvent) =>
    noticeSubjectOfEvent(event, "project" in event && pausedProjects.has(event.project))

  const tellNewsOfEvent = (event: DaemonEvent) =>
    Effect.suspend(() => {
      const news = newsInEvent(event)
      followPauseOfProject(event)
      if (news === undefined) return Effect.void
      return showNoticeUnlessPageShowsIt(news)
    })

  createEffect(
    () => location.pathname,
    (path) => closeNoticesThat((subject) => pageShowsSubject(path, subject)),
  )
  onSettled(() => {
    const watching = Effect.runFork(Stream.runForEach(daemon["daemon.watch"](), tellNewsOfEvent))
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
      queue.closeAll()
    }
  })
  return queue
}
