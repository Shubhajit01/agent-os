import { For } from "solid-js"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"

/**
 * The shape of a page of titled sections with rows (Settings, Setup) while it loads, so the
 * page does not jump when the content comes.
 */
export function PageSectionsLoading(props: { label: string; sectionCount: number }) {
  const sections = () => Array.from({ length: props.sectionCount }, (_, index) => index)
  return (
    <LoadingPlaceholder label={props.label} class="flex flex-col gap-10">
      <For each={sections()}>
        {() => (
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-2">
              <Skeleton class="h-5 w-40" />
              <Skeleton class="h-4 w-80 max-w-full" />
            </div>
            <div class="flex flex-col gap-2">
              <Skeleton class="h-12" />
              <Skeleton class="h-12" />
            </div>
          </div>
        )}
      </For>
    </LoadingPlaceholder>
  )
}
